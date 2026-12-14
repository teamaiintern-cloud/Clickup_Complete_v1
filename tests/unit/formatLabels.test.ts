import {
  formatActionLabel,
  formatEntityTitle,
  formatEnumLabel,
  formatFieldLabel,
  formatKeyValueSummary,
  formatOperatorLabel,
  formatPriorityLabel,
  formatRoleLabel,
  formatStatusLabel,
  isUuid,
  parseBracketTag,
  safeDisplayText,
} from "@/lib/formatLabels";

describe("lib/formatLabels human-readable formatters", () => {
  it("formats task, sprint, timesheet, and run statuses cleanly", () => {
    expect(formatStatusLabel("in_progress")).toBe("In Progress");
    expect(formatStatusLabel("todo")).toBe("To Do");
    expect(formatStatusLabel("completed")).toBe("Completed");
    expect(formatStatusLabel("not_started")).toBe("Not Started");
    expect(formatStatusLabel("succeeded")).toBe("Succeeded");
    expect(formatStatusLabel("custom_review_stage")).toBe("Custom Review Stage");
  });

  it("formats priorities, roles, operators, fields, and actions cleanly", () => {
    expect(formatPriorityLabel("urgent")).toBe("Urgent");
    expect(formatPriorityLabel("high_priority")).toBe("High");
    expect(formatRoleLabel("OWNER")).toBe("Owner");
    expect(formatRoleLabel("limited_member")).toBe("Limited Member");
    expect(formatOperatorLabel("eq")).toBe("is");
    expect(formatOperatorLabel("neq")).toBe("is not");
    expect(formatFieldLabel("true_false")).toBe("Yes / No");
    expect(formatFieldLabel("sprint_burndown")).toBe("Sprint Burndown");
    expect(formatActionLabel("set_priority")).toBe("Change Priority");
    expect(formatActionLabel("task_created")).toBe("Task Created");
    expect(formatEnumLabel("api_key")).toBe("API Key");
  });

  it("blocks raw UUIDs, undefined, NaN, null, and [object Object]", () => {
    const uuid = "88e386fe-7e74-4fa3-8266-1a8edf1eac6e";
    expect(isUuid(uuid)).toBe(true);
    expect(formatEntityTitle(uuid, "Workspace")).toBe("Workspace");
    expect(formatEntityTitle("[object Object]", "Task")).toBe("Task");
    expect(formatEntityTitle("undefined", "Task")).toBe("Task");
    expect(safeDisplayText(Number.NaN, "Empty")).toBe("Empty");
    expect(safeDisplayText({ label: "New York" })).toBe("New York");
    expect(safeDisplayText(["Alpha", "Beta"])).toBe("Alpha, Beta");
  });

  it("parses legacy bracket tags into clean category badges", () => {
    expect(parseBracketTag("[Announcement] Welcome to v2")).toEqual({
      category: "Announcement",
      body: "Welcome to v2",
    });
    expect(parseBracketTag("Plain update body")).toEqual({
      category: null,
      body: "Plain update body",
    });
  });

  it("formats state diff objects into human key/value pairs without JSON dumps", () => {
    const summary = formatKeyValueSummary({
      status: "in_progress",
      priority: "urgent",
      assignee_id: "88e386fe-7e74-4fa3-8266-1a8edf1eac6e",
    });
    expect(summary).toEqual([
      { label: "Status", value: "In Progress" },
      { label: "Priority", value: "Urgent" },
      { label: "Assignee", value: "Linked item" },
    ]);
  });
});
