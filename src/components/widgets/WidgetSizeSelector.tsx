"use client";

import { Check, X } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  KPI_SIZE_PRESETS,
  type WidgetDefinition,
  type WidgetSizePreset,
  type WidgetSizePresetId,
} from "@/lib/widgets/types";

/**
 * Miniature proportional preview of a widget preset, styled like the iPhone
 * Home Screen widget size picker. Avoids exposing raw grid coordinates as
 * primary UI.
 */
export function WidgetPresetPreviewCard({
  preset,
  title,
  selected,
  onSelect,
}: {
  preset: WidgetSizePreset;
  title: string;
  selected: boolean;
  onSelect: () => void;
}) {
  // Proportional miniature box dimensions based on w/h ratio
  const boxClass =
    preset.id === "small"
      ? "w-24 h-24"
      : preset.id === "medium"
        ? "w-40 h-24"
        : preset.id === "wide"
          ? "w-56 h-28"
          : "w-44 h-32";

  return (
    <button
      type="button"
      onClick={onSelect}
      className={cn(
        "group relative flex flex-col items-center gap-2.5 rounded-2xl p-4 border transition-all duration-200 text-left",
        selected
          ? "border-primary bg-accent/40 ring-2 ring-primary/30 shadow-surface-raised"
          : "border-border/70 bg-muted/25 hover:bg-muted/50 hover:border-border"
      )}
    >
      {selected && (
        <span className="absolute top-2.5 right-2.5 h-5 w-5 rounded-full bg-primary text-primary-foreground flex items-center justify-center shadow-sm">
          <Check className="h-3 w-3" />
        </span>
      )}

      {/* Miniature Proportional Bento Card */}
      <div className="flex items-center justify-center min-h-[132px] w-full">
        <div
          className={cn(
            "rounded-[16px] bg-card border border-border/60 shadow-surface p-2.5 flex flex-col justify-between transition-transform duration-200 group-hover:scale-[1.03]",
            boxClass
          )}
        >
          {/* Miniature Top Row */}
          <div className="flex items-center justify-between gap-1.5">
            <span className="text-[9px] font-semibold text-muted-foreground truncate">
              {title}
            </span>
            <span className="h-3.5 w-3.5 rounded-md bg-accent flex items-center justify-center shrink-0">
              <span className="h-1.5 w-1.5 rounded-full bg-primary" />
            </span>
          </div>

          {/* Miniature Content Composition */}
          {preset.previewKind === "kpi" && (
            <div className="space-y-1">
              <div className="h-4 w-12 rounded-md bg-foreground/85" />
              <div className="h-1.5 w-10 rounded-full bg-muted-foreground/30" />
            </div>
          )}

          {preset.previewKind === "kpi-detail" && (
            <div className="space-y-1.5">
              <div className="flex items-baseline justify-between gap-2">
                <div className="h-4 w-16 rounded-md bg-foreground/85" />
                <div className="h-3 w-8 rounded-full bg-primary/25" />
              </div>
              <div className="h-1.5 w-24 rounded-full bg-muted-foreground/25" />
            </div>
          )}

          {preset.previewKind === "chart" && (
            <div className="space-y-1.5 flex-1 flex flex-col justify-end pt-1">
              <div className="h-3 w-14 rounded bg-foreground/80" />
              <div className="flex items-end gap-1 h-10 pt-1">
                <div className="flex-1 h-[45%] rounded-t bg-primary/40" />
                <div className="flex-1 h-[70%] rounded-t bg-primary/65" />
                <div className="flex-1 h-[55%] rounded-t bg-primary/50" />
                <div className="flex-1 h-[90%] rounded-t bg-primary" />
                <div className="flex-1 h-[75%] rounded-t bg-primary/75" />
              </div>
            </div>
          )}

          {preset.previewKind === "list" && (
            <div className="space-y-1.5 pt-1">
              <div className="flex items-center justify-between gap-2">
                <div className="h-2 w-20 rounded-full bg-foreground/60" />
                <div className="h-2 w-6 rounded-full bg-primary/60" />
              </div>
              <div className="flex items-center justify-between gap-2">
                <div className="h-2 w-16 rounded-full bg-foreground/45" />
                <div className="h-2 w-8 rounded-full bg-primary/45" />
              </div>
              <div className="flex items-center justify-between gap-2">
                <div className="h-2 w-24 rounded-full bg-foreground/35" />
                <div className="h-2 w-5 rounded-full bg-primary/35" />
              </div>
            </div>
          )}

          {preset.previewKind === "split" && (
            <div className="grid grid-cols-3 gap-2 items-end pt-1 flex-1">
              <div className="space-y-1">
                <div className="h-3.5 w-12 rounded bg-foreground/85" />
                <div className="h-1.5 w-10 rounded-full bg-muted-foreground/30" />
              </div>
              <div className="col-span-2 flex items-end gap-1 h-10">
                <div className="flex-1 h-[50%] rounded-t bg-primary/45" />
                <div className="flex-1 h-[80%] rounded-t bg-primary/70" />
                <div className="flex-1 h-[60%] rounded-t bg-primary/55" />
                <div className="flex-1 h-[95%] rounded-t bg-primary" />
                <div className="flex-1 h-[70%] rounded-t bg-primary/75" />
                <div className="flex-1 h-[85%] rounded-t bg-primary/85" />
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Preset Name & Content Description */}
      <div className="text-center">
        <p className="text-xs font-semibold text-foreground">{preset.label}</p>
        <p className="text-[11px] text-muted-foreground">{preset.caption}</p>
      </div>
    </button>
  );
}

export function WidgetSizeSelectorModal({
  def,
  currentPresetId,
  onSelect,
  onClose,
}: {
  def: WidgetDefinition;
  currentPresetId: WidgetSizePresetId;
  onSelect: (preset: WidgetSizePreset) => void;
  onClose: () => void;
}) {
  const presets =
    def.sizePresets && def.sizePresets.length > 0 ? def.sizePresets : KPI_SIZE_PRESETS;

  return (
    <div className="fixed inset-0 z-50 bg-black/45 backdrop-blur-[2px] flex items-center justify-center p-4">
      <div className="bg-card text-card-foreground rounded-[24px] border border-border/60 shadow-surface-raised w-full max-w-2xl overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-border/60">
          <div>
            <h3 className="text-base font-semibold text-foreground">
              Pilih Ukuran Widget: {def.title}
            </h3>
            <p className="text-xs text-muted-foreground mt-0.5">
              Klik salah satu preview untuk mengubah tampilan dan komposisi widget
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="h-8 w-8 rounded-full flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
            aria-label="Tutup pemilih ukuran"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-6 flex flex-wrap items-stretch justify-center gap-4">
          {presets.map((preset) => (
            <WidgetPresetPreviewCard
              key={preset.id}
              preset={preset}
              title={def.title}
              selected={preset.id === currentPresetId}
              onSelect={() => onSelect(preset)}
            />
          ))}
        </div>
      </div>
    </div>
  );
}
