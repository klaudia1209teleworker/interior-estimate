"use client";

import { isGroupFloor, wallsBoundToSpace } from "@/lib/area";
import type { AnnotationRecord, FloorPolygon } from "@/lib/types";

interface Props {
  annotation: AnnotationRecord | null;
  onChange: (floors: FloorPolygon[]) => void;
  disabled?: boolean;
  selectedFloorId?: string | null;
  onSelectFloor?: (id: string | null) => void;
  onDeleteSpace?: (spaceId: string) => void;
  /** 步驟2：從紫識別區產生空間 */
  onCreateFromRecognition?: () => void;
}

export function RegionGroupPanel({
  annotation,
  onChange,
  disabled,
  selectedFloorId = null,
  onSelectFloor,
  onDeleteSpace,
  onCreateFromRecognition,
}: Props) {
  if (!annotation) {
    return (
      <section>
        <h2 className="text-sm font-semibold text-slate-800">空間</h2>
        <p className="mt-2 text-xs text-slate-500">上傳並標註後顯示</p>
      </section>
    );
  }

  const groups = annotation.floors.filter((f) => isGroupFloor(f));

  return (
    <section className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-slate-800">空間（綠框）</h2>
        {onCreateFromRecognition && (
          <button
            type="button"
            disabled={disabled}
            className="shrink-0 rounded border border-emerald-600 bg-emerald-50 px-1.5 py-0.5 text-[10px] font-medium text-emerald-900 hover:bg-emerald-100 disabled:opacity-40"
            onClick={onCreateFromRecognition}
          >
            從辨識區產生
          </button>
        )}
      </div>
      <p className="text-[11px] text-slate-600">
        步驟2：從辨識產生或「＋空間」手繪。鎖定後計地板。選空間會聯動高亮所屬牆。
      </p>
      {groups.length === 0 ? (
        <p className="text-[11px] text-slate-500">
          尚無空間。請「從辨識區產生」或「＋空間」手繪後閉合。
        </p>
      ) : (
        <ul className="space-y-1.5">
          {groups.map((g, i) => {
            const wallN = wallsBoundToSpace(annotation.walls, g.id).length;
            const selected = selectedFloorId === g.id;
            return (
              <li
                key={g.id}
                className={`rounded border px-2 py-1.5 ${
                  selected
                    ? "border-emerald-600 bg-emerald-100 ring-1 ring-emerald-600/30"
                    : "border-emerald-200 bg-emerald-50/50"
                }`}
              >
                <button
                  type="button"
                  className="mb-1 text-[10px] text-emerald-900 underline"
                  onClick={() =>
                    onSelectFloor?.(selected ? null : g.id)
                  }
                >
                  {selected ? "取消選取（聯動高亮）" : "選取並聯動牆"}
                </button>
                <div className="flex items-center gap-2">
                  <input
                    className="min-w-0 flex-1 rounded border border-emerald-200 bg-white px-1.5 py-0.5 text-xs text-slate-900"
                    value={g.label ?? ""}
                    placeholder={`空間 ${i + 1}`}
                    disabled={disabled || g.locked}
                    title={g.locked ? "已鎖定，無法改名" : "空間名稱（可空；清空不會刪除）"}
                    onFocus={() => onSelectFloor?.(g.id)}
                    onChange={(e) => {
                      const label = e.target.value;
                      onChange(
                        annotation.floors.map((f) =>
                          f.id === g.id
                            ? {
                                ...f,
                                label,
                                userNamed: true,
                                kind: "group",
                              }
                            : f,
                        ),
                      );
                    }}
                  />
                  {!g.locked && (
                    <button
                      type="button"
                      disabled={disabled}
                      className="shrink-0 rounded border border-emerald-600 bg-emerald-600 px-1.5 py-0.5 text-[10px] font-medium text-white hover:bg-emerald-700 disabled:opacity-50"
                      onClick={() => {
                        onChange(
                          annotation.floors.map((f) =>
                            f.id === g.id
                              ? { ...f, locked: true, kind: "group" }
                              : f,
                          ),
                        );
                      }}
                    >
                      鎖定
                    </button>
                  )}
                  {g.locked && (
                    <span className="shrink-0 text-[10px] font-medium text-emerald-800">
                      已鎖定
                    </span>
                  )}
                  {onDeleteSpace && !g.locked && (
                    <button
                      type="button"
                      disabled={disabled}
                      className="shrink-0 rounded border border-rose-300 bg-white px-1.5 py-0.5 text-[10px] text-rose-800 hover:bg-rose-50 disabled:opacity-50"
                      title="刪除空間：未定案牆刪除，鎖定／確認牆改未歸屬"
                      onClick={() => onDeleteSpace(g.id)}
                    >
                      刪
                    </button>
                  )}
                </div>
                <div className="mt-0.5 text-[10px] text-slate-500">
                  {g.autoGenerated ? "來自辨識區" : "手動"}
                  {g.userNamed ? " · 已命名" : ""}
                  {` · 綁定 ${wallN} 段牆`}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
