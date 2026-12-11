"use client";

import { useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Pencil, Play, Trash2, Check, X } from "lucide-react";
import useGetCurrentWorkspace from "@/hooks/useGetCurrentWorkspace";
import { createSkill, deleteSkill, listSkills, updateSkill } from "@/lib/supabase/shell";
import { EmptyCreate, HubFrame, PrimaryButton, fieldClass } from "../../_components/Suite/HubFrame";

export default function SkillsPage() {
  const params = useParams();
  const router = useRouter();
  const { workspaceId: activeWorkspaceId } = useGetCurrentWorkspace();
  const workspaceId = (typeof params?.id === "string" && params.id) || activeWorkspaceId || "";
  const queryClient = useQueryClient();
  const [title, setTitle] = useState("");
  const [prompt, setPrompt] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editPrompt, setEditPrompt] = useState("");
  const [error, setError] = useState("");
  const skills = useQuery({
    queryKey: ["skills", workspaceId],
    queryFn: () => listSkills(workspaceId),
    enabled: Boolean(workspaceId),
  });

  const handleSaveEdit = async (skillId: string) => {
    if (!editTitle.trim() || !editPrompt.trim()) return;
    setError("");
    try {
      await updateSkill(skillId, editTitle, editPrompt);
      setEditingId(null);
      await queryClient.invalidateQueries({ queryKey: ["skills", workspaceId] });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not update the skill.");
    }
  };

  return (
    <HubFrame
      title="Skills"
      subtitle="Reusable Brain AI prompts for this workspace."
      error={error || (skills.error instanceof Error ? skills.error.message : "")}
    >
      <form
        className="mb-4 flex flex-wrap gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          setError("");
          void createSkill(workspaceId, title, prompt)
            .then(() => {
              setTitle("");
              setPrompt("");
              return queryClient.invalidateQueries({ queryKey: ["skills", workspaceId] });
            })
            .catch((caught) =>
              setError(caught instanceof Error ? caught.message : "Could not save the skill.")
            );
        }}
      >
        <input
          className={fieldClass}
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          placeholder="Title"
          aria-label="Skill title"
          required
        />
        <input
          className={`${fieldClass} min-w-[220px] flex-1`}
          value={prompt}
          onChange={(event) => setPrompt(event.target.value)}
          placeholder="Prompt (e.g. Summarize my overdue tasks)"
          aria-label="Prompt"
          required
        />
        <PrimaryButton type="submit">Save skill</PrimaryButton>
      </form>
      {(skills.data ?? []).length === 0 ? (
        <EmptyCreate
          title="No skills"
          body="Save a ClickUp Brain prompt you want to reuse."
          label="Refresh"
          onClick={() => void queryClient.invalidateQueries({ queryKey: ["skills", workspaceId] })}
        />
      ) : (
        <ul className="space-y-2">
          {(skills.data ?? []).map((skill) => {
            const isEditing = editingId === skill.id;
            return (
              <li
                key={skill.id}
                data-testid="skill-item"
                className="rounded-lg border border-cu-border bg-cu-surface px-3.5 py-2.5 text-sm"
              >
                {isEditing ? (
                  <div className="space-y-2">
                    <input
                      className={`${fieldClass} w-full`}
                      value={editTitle}
                      onChange={(e) => setEditTitle(e.target.value)}
                      aria-label="Edit skill title"
                    />
                    <input
                      className={`${fieldClass} w-full`}
                      value={editPrompt}
                      onChange={(e) => setEditPrompt(e.target.value)}
                      aria-label="Edit skill prompt"
                    />
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void handleSaveEdit(skill.id)}
                        className="inline-flex h-7 items-center gap-1 rounded-md bg-cu-accent px-2.5 text-xs font-semibold text-white hover:bg-cu-accent-hover"
                      >
                        <Check className="h-3.5 w-3.5" /> Save
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingId(null)}
                        className="inline-flex h-7 items-center gap-1 rounded-md border border-cu-border px-2.5 text-xs text-cu-text-secondary hover:bg-cu-hover"
                      >
                        <X className="h-3.5 w-3.5" /> Cancel
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <p className="font-medium text-cu-text">{skill.title}</p>
                      <p className="text-xs text-cu-text-secondary">{skill.prompt}</p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <button
                        type="button"
                        data-testid="skill-run-btn"
                        onClick={() =>
                          router.push(
                            `/${workspaceId}/ai?prompt=${encodeURIComponent(skill.prompt)}`
                          )
                        }
                        className="inline-flex h-7 items-center gap-1 rounded-md bg-cu-accent-soft px-2.5 text-xs font-semibold text-cu-accent-text hover:bg-cu-accent/20"
                      >
                        <Play className="h-3 w-3" /> Run in Brain
                      </button>
                      <button
                        type="button"
                        aria-label={`Edit ${skill.title}`}
                        onClick={() => {
                          setEditingId(skill.id);
                          setEditTitle(skill.title);
                          setEditPrompt(skill.prompt);
                        }}
                        className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-cu-border text-cu-text-secondary hover:bg-cu-hover hover:text-cu-text"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        aria-label={`Delete ${skill.title}`}
                        onClick={() =>
                          void deleteSkill(skill.id)
                            .then(() =>
                              queryClient.invalidateQueries({ queryKey: ["skills", workspaceId] })
                            )
                            .catch((caught) =>
                              setError(
                                caught instanceof Error ? caught.message : "Could not delete skill."
                              )
                            )
                        }
                        className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-cu-border text-cu-text-muted hover:text-red-500"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </HubFrame>
  );
}
