import { classifyArtifact, formatFileSize } from "@/features/artifacts/ArtifactsHub";
import { POST_CATEGORIES, POST_REACTION_EMOJIS } from "@/lib/supabase/posts";
import { DEFAULT_BRAIN_MODEL, resolveConfiguredBrainModel, SUPPORTED_BRAIN_MODELS } from "@/lib/ai/brain/models";

describe("Artifacts, Posts & Brain Model Config Helpers", () => {
  const origModel = process.env.GEMINI_MODEL;

  afterEach(() => {
    if (origModel === undefined) delete process.env.GEMINI_MODEL;
    else process.env.GEMINI_MODEL = origModel;
  });

  it("formats human-readable file sizes cleanly", () => {
    expect(formatFileSize(0)).toBe("—");
    expect(formatFileSize(512)).toBe("512 B");
    expect(formatFileSize(2048)).toBe("2.0 KB");
    expect(formatFileSize(412 * 1024)).toBe("412 KB");
    expect(formatFileSize(2.4 * 1024 * 1024)).toBe("2.4 MB");
  });

  it("classifies workspace artifacts accurately across categories", () => {
    expect(classifyArtifact({ kind: "attachment", mimeType: "image/png", fileName: "wireframe.png" })).toBe("Images");
    expect(classifyArtifact({ kind: "attachment", mimeType: "application/pdf", fileName: "spec.pdf" })).toBe("PDFs");
    expect(classifyArtifact({ kind: "attachment", mimeType: "text/csv", fileName: "metrics.csv" })).toBe("Spreadsheets");
    expect(classifyArtifact({ kind: "attachment", mimeType: "application/zip", fileName: "release.zip" })).toBe("Code & Archives");
    expect(classifyArtifact({ kind: "clip", mimeType: "video/webm", fileName: "demo.webm" })).toBe("Clips");
    expect(classifyArtifact({ kind: "attachment", mimeType: "text/plain", fileName: "notes.txt" })).toBe("Documents");
  });

  it("exposes curated Post categories and emoji reactions", () => {
    expect(POST_CATEGORIES).toContain("Announcement");
    expect(POST_CATEGORIES).toContain("Release Note");
    expect(POST_REACTION_EMOJIS).toEqual(["👍", "🎉", "❤️", "👀", "🚀"]);
  });

  it("resolves active Brain model strictly to cheap Lite models (default gemini-3.5-flash-lite)", () => {
    delete process.env.GEMINI_MODEL;
    expect(DEFAULT_BRAIN_MODEL).toBe("gemini-3.5-flash-lite");
    expect(SUPPORTED_BRAIN_MODELS).toEqual(["gemini-3.5-flash-lite", "gemini-2.5-flash-lite"]);
    expect(resolveConfiguredBrainModel()).toBe("gemini-3.5-flash-lite");

    process.env.GEMINI_MODEL = "gemini-3.5-flash";
    expect(resolveConfiguredBrainModel()).toBe("gemini-3.5-flash-lite");

    process.env.GEMINI_MODEL = "gemini-2.5-flash-lite";
    expect(resolveConfiguredBrainModel()).toBe("gemini-2.5-flash-lite");
  });
});
