import {
  formatMemberFallback,
  formatPriorityLabel,
  formatStatusLabel,
  stripUiArtifacts,
} from "@/lib/formatLabels";
import {
  dateInputToIso,
  formatMinutesLabel,
  isoToDateInput,
  parseEstimateToMinutes,
  validateDateRange,
} from "@/lib/dateHelpers";
import {
  SHAPE_CATALOG,
  buildConnectorSvgPath,
  buildSmoothFreehandPath,
  computeAlignmentGuides,
  exportWhiteboardSvg,
  findNearestPort,
  getNodePortPoint,
  resolveConnectorGeometry,
  type WhiteboardItem,
} from "@/lib/whiteboards/canvas";
import {
  MAX_AUTOMATION_DEPTH,
  canRunAtDepth,
  describeAutomationRule,
  evaluateAutomationConditions,
  interpolateAutomationTemplate,
  resolveRelativeDueDate,
  simulateAutomationDryRun,
  type EvaluatableTask,
} from "@/lib/automations/engine";

describe("Workstream 1 — anti-artifact formatting", () => {
  test("strips square brackets, markdown syntax, UUIDs, and hex hashes cleanly", () => {
    expect(stripUiArtifacts("[TODO] Ship **release** [docs](https://clickup.com)")).toBe(
      "Ship release docs"
    );
    expect(stripUiArtifacts("Task cu-8a9f21 #a3f9c2 {{status}}")).toBe("Task");
    expect(
      stripUiArtifacts("Owner 550e8400-e29b-41d4-a716-446655440000 updated")
    ).toBe("Owner updated");
    expect(stripUiArtifacts("undefined", "Fallback")).toBe("Fallback");
    expect(formatMemberFallback(null, null)).toBe("Team Member");
    expect(formatMemberFallback("550e8400-e29b-41d4-a716-446655440000", "alex@acme.io")).toBe(
      "alex@acme.io"
    );
    expect(formatStatusLabel("in_progress")).toBe("In Progress");
    expect(formatPriorityLabel("high_priority")).toBe("High");
  });
});

describe("Workstream 2 — time estimate parsing and timezone-safe dates", () => {
  test("parses human duration strings and rejects invalid/negative input", () => {
    expect(parseEstimateToMinutes("30m")).toBe(30);
    expect(parseEstimateToMinutes("2h")).toBe(120);
    expect(parseEstimateToMinutes("1h 30m")).toBe(90);
    expect(parseEstimateToMinutes("1.5h")).toBe(90);
    expect(parseEstimateToMinutes("2d")).toBe(960);
    expect(parseEstimateToMinutes("45")).toBe(45);
    expect(parseEstimateToMinutes("")).toBeNull();
    expect(parseEstimateToMinutes("-2h")).toBeUndefined();
    expect(parseEstimateToMinutes("abc")).toBeUndefined();

    expect(formatMinutesLabel(90)).toBe("1h 30m");
    expect(formatMinutesLabel(540)).toBe("1d 1h");
    expect(formatMinutesLabel(null)).toBe("—");
  });

  test("round-trips date inputs without timezone off-by-one shift and validates range", () => {
    const iso = dateInputToIso("2026-12-20");
    expect(iso).toBe("2026-12-20T12:00:00.000Z");
    expect(isoToDateInput(iso)).toBe("2026-12-20");
    expect(validateDateRange("2026-12-10T12:00:00.000Z", "2026-12-20T12:00:00.000Z")).toEqual({
      valid: true,
    });
    const invalid = validateDateRange("2026-12-25T12:00:00.000Z", "2026-12-20T12:00:00.000Z");
    expect(invalid.valid).toBe(false);
  });
});

describe("Workstream 3 — enterprise whiteboard smart connectors, ports, guides, and SVG", () => {
  const mkNode = (overrides: Partial<WhiteboardItem>): WhiteboardItem => ({
    id: overrides.id ?? "n1",
    whiteboardId: "wb-1",
    kind: overrides.kind ?? "rect",
    x: overrides.x ?? 100,
    y: overrides.y ?? 100,
    width: overrides.width ?? 160,
    height: overrides.height ?? 100,
    zIndex: overrides.zIndex ?? 1,
    groupId: null,
    textContent: overrides.textContent ?? "Node",
    color: overrides.color ?? "#FFFFFF",
    points: overrides.points ?? [],
    fromItemId: overrides.fromItemId ?? null,
    toItemId: overrides.toItemId ?? null,
    imagePath: null,
    imageUrl: null,
    frameOrder: 0,
    rotation: overrides.rotation ?? 0,
    style: overrides.style ?? {},
  });

  test("includes hexagon shape and resolves rotation-aware ports & live re-routing", () => {
    expect(SHAPE_CATALOG.some((s) => s.kind === "hexagon")).toBe(true);

    const a = mkNode({ id: "a", x: 100, y: 100, width: 100, height: 80 });
    const b = mkNode({ id: "b", x: 400, y: 100, width: 100, height: 80 });
    const conn = mkNode({
      id: "c1",
      kind: "connector",
      fromItemId: "a",
      toItemId: "b",
      style: { fromPort: "right", toPort: "left", connectorStyle: "elbow", connectorLabel: "Yes" },
    });

    const g1 = resolveConnectorGeometry(conn, new Map([["a", a], ["b", b]]));
    expect(g1).toEqual({
      x1: 200,
      y1: 140,
      x2: 400,
      y2: 140,
      mx: 300,
      my: 140,
      fromSide: "right",
      toSide: "left",
    });

    // Move Shape A dynamically -> connector endpoint moves cleanly with Shape A
    const aMoved = { ...a, x: 150, y: 260 };
    const g2 = resolveConnectorGeometry(conn, new Map([["a", aMoved], ["b", b]]));
    expect(g2?.x1).toBe(250);
    expect(g2?.y1).toBe(300);
    expect(g2?.x2).toBe(400);
    expect(g2?.y2).toBe(140);

    // Curved and rounded-elbow SVG paths
    expect(buildConnectorSvgPath(g2!, "curved")).toContain(" C ");
    expect(buildConnectorSvgPath(g2!, "elbow")).toContain(" Q ");
    expect(buildConnectorSvgPath(g2!, "straight")).toBe("M 250 300 L 400 140");

    // Nearest port + rotation port geometry
    expect(findNearestPort(a, { x: 150, y: 90 })).toBe("top");
    const rotated = getNodePortPoint({ ...a, rotation: 90 }, "right");
    expect(Math.round(rotated.x)).toBe(150);
    expect(Math.round(rotated.y)).toBe(190);
  });

  test("computes alignment snap guides, smooth pen curves, and exports standalone SVG", () => {
    const a = mkNode({ id: "a", x: 100, y: 100, width: 120, height: 80 });
    const b = mkNode({ id: "b", x: 103, y: 260, width: 120, height: 80 });
    const snapRes = computeAlignmentGuides({ x: b.x, y: b.y, width: b.width, height: b.height }, [a], 6);
    expect(snapRes.snapDx).toBe(-3);
    expect(snapRes.guides.some((g) => g.axis === "x" && g.pos === 100)).toBe(true);

    const smooth = buildSmoothFreehandPath([
      { x: 0, y: 0 },
      { x: 10, y: 20 },
      { x: 30, y: 25 },
      { x: 50, y: 10 },
    ]);
    expect(smooth).toContain(" Q ");

    const svg = exportWhiteboardSvg("Architecture", [a, b]);
    expect(svg).toContain("<svg");
    expect(svg).toContain("Architecture");
    expect(svg).toContain("Node");
  });
});

describe("Workstream 4 — ClickUp Automations engine", () => {
  const sampleTask: EvaluatableTask = {
    id: "t-1",
    taskName: "Fix login timeout bug",
    status: "in_progress",
    priority: "urgent",
    listId: "list-1",
    spaceId: "space-1",
    folderId: "folder-1",
    dueDate: "2026-12-20T12:00:00.000Z",
    timeEstimateMinutes: 180,
    assigneeIds: ["user-1"],
    tags: ["Backend", "Bug"],
  };

  test("evaluates AND/OR multi-conditions, relative due dates, variables, and depth guard", () => {
    const andMatch = evaluateAutomationConditions(
      {
        combinator: "AND",
        rules: [
          { field: "status", operator: "eq", value: "in_progress" },
          { field: "priority", operator: "eq", value: "urgent" },
          { field: "tag", operator: "contains", value: "bug" },
          { field: "time_estimate_minutes", operator: "gt", value: "120" },
        ],
      },
      sampleTask
    );
    expect(andMatch.matched).toBe(true);

    const orMatch = evaluateAutomationConditions(
      {
        combinator: "OR",
        rules: [
          { field: "status", operator: "eq", value: "completed" },
          { field: "task_name", operator: "contains", value: "timeout" },
        ],
      },
      sampleTask
    );
    expect(orMatch.matched).toBe(true);

    const fixedNow = new Date("2026-12-10T08:00:00.000Z");
    expect(resolveRelativeDueDate("+2d", fixedNow)).toBe("2026-12-12T12:00:00.000Z");
    expect(resolveRelativeDueDate("+1w", fixedNow)).toBe("2026-12-17T12:00:00.000Z");
    expect(resolveRelativeDueDate("today", fixedNow)).toBe("2026-12-10T12:00:00.000Z");

    expect(
      interpolateAutomationTemplate(
        "{{task_name}} is {{status}} ({{priority}}) est {{estimate}} {{unknown_var}}",
        sampleTask
      )
    ).toBe("Fix login timeout bug is In Progress (Urgent) est 3h");

    expect(canRunAtDepth(0)).toBe(true);
    expect(canRunAtDepth(MAX_AUTOMATION_DEPTH - 1)).toBe(true);
    expect(canRunAtDepth(MAX_AUTOMATION_DEPTH)).toBe(false);
  });

  test("generates plain-English rule preview and dry-run simulation", () => {
    const preview = describeAutomationRule({
      triggerKind: "status_changed",
      scopeType: "space",
      scopeName: "Engineering",
      conditions: {
        combinator: "AND",
        triggerFrom: "todo",
        triggerTo: "in_progress",
        rules: [{ field: "priority", operator: "eq", value: "urgent" }],
      },
      actions: [
        { type: "add_tag", tag: "Escalated" },
        { type: "set_due_date", due_date: "+2d" },
      ],
    });
    expect(preview).toContain("from To Do to In Progress");
    expect(preview).toContain('in Space "Engineering"');
    expect(preview).toContain('Add Tag "Escalated"');

    const dry = simulateAutomationDryRun(
      {
        scopeType: "space",
        scopeId: "space-1",
        conditions: {
          combinator: "AND",
          rules: [{ field: "priority", operator: "eq", value: "urgent" }],
        },
        actions: [
          { type: "set_status", status: "completed" },
          { type: "set_estimate", minutes: 90 },
        ],
      },
      sampleTask
    );
    expect(dry.wouldExecute).toBe(true);
    expect(dry.beforeSummary.Status).toBe("In Progress");
    expect(dry.afterSummary.Status).toBe("Completed");
    expect(dry.afterSummary.Estimate).toBe("1h 30m");
  });
});
