import { ActionIcon, Menu, Text, Title } from "@mantine/core";
import { useState } from "react";
import { Link } from "react-router";
import type { TechStatus } from "../../shared/labels";
import type { ShelfEditor } from "../hooks/useShelfEditor";
import type { OverviewCategory, OverviewSubcategory, OverviewTech } from "../shelf";
import { NameField } from "./NameField";
import { RemoveSubcategory } from "./RemoveSubcategory";
import { SubcategorySelect } from "./SubcategorySelect";
import { TechItem } from "./TechItem";

type Row = { key: string; label: string | null; subcategory: OverviewSubcategory | null; techs: OverviewTech[] };

const ROW_LIMIT = 5;

type ShelfProps = {
  category: OverviewCategory;
  rows: Row[];
  filtering: boolean;
  openRows: readonly string[];
  onToggleRow: (key: string) => void;
  onRated: (id: string, status: TechStatus) => void;
  /** 閲覧だけの幅では null。 */
  editor: ShelfEditor | null;
};

/** 全体図の大分類 1 つ。小分類 1 つを 1 行にする。 */
export function Shelf(props: ShelfProps) {
  const { category, rows, editor } = props;
  const [renaming, setRenaming] = useState(false);
  const categoryId = category.id;
  const arranging = editor !== null && !props.filtering && categoryId !== null ? editor : null;
  const owned = rows.flatMap((row) => (row.subcategory === null ? [] : [row.subcategory.id]));
  return (
    <section className="shelf" data-category={categoryId ?? ""}>
      <div className="shelf-head">
        {renaming && arranging !== null && categoryId !== null ? (
          <NameField
            label="大分類の名前"
            initial={category.name}
            onDone={(name) => {
              setRenaming(false);
              if (name !== null) {
                arranging.rename("categories", { id: categoryId, name: category.name }, name);
              }
            }}
          />
        ) : (
          <Title order={2}>
            {category.name} <small>{uniqueTechs(rows).size}</small>
          </Title>
        )}
        {arranging === null || renaming ? null : (
          <EditMenu label={`${category.name} を編集`}>
            <Menu.Item onClick={() => setRenaming(true)}>名前を変える</Menu.Item>
          </EditMenu>
        )}
      </div>
      {rows.map((row) => {
        const place = row.subcategory === null ? -1 : owned.indexOf(row.subcategory.id);
        return (
          <ShelfRow
            key={row.key}
            {...props}
            row={row}
            arranging={arranging}
            upAfter={place > 0 ? (owned[place - 2] ?? null) : undefined}
            downAfter={place >= 0 ? owned[place + 1] : undefined}
          />
        );
      })}
      {arranging === null || categoryId === null ? null : (
        <ShelfFoot {...props} categoryId={categoryId} arranging={arranging} />
      )}
    </section>
  );
}

function ShelfRow(
  props: ShelfProps & {
    row: Row;
    arranging: ShelfEditor | null;
    /** 1 つ上、1 つ下へ動かすときに直前へ来る小分類。動かせないときは undefined。 */
    upAfter: string | null | undefined;
    downAfter: string | undefined;
  },
) {
  const { category, row, editor, arranging, filtering } = props;
  const { subcategory } = row;
  const rowKey = `${category.id}/${row.key}`;
  const open = props.openRows.includes(rowKey);
  const foldable = !filtering && row.techs.length > ROW_LIMIT;
  const visible = foldable && !open ? row.techs.slice(0, ROW_LIMIT) : row.techs;
  const rowId = subcategory?.id ?? null;
  return (
    <div className="shelf-row" data-row={rowId ?? ""}>
      {row.label === null ? null : subcategory === null || arranging === null ? (
        <Text className="shelf-label">
          {subcategory === null ? row.label : <Link to={`/subcategories/${subcategory.id}`}>{row.label}</Link>}
        </Text>
      ) : (
        <EditableLabel
          category={category}
          subcategory={subcategory}
          editor={arranging}
          upAfter={props.upAfter}
          downAfter={props.downAfter}
        />
      )}
      <div className="shelf-techs">
        {visible.map((tech) => (
          <TechItem
            key={tech.id}
            id={tech.id}
            name={tech.name}
            status={tech.status}
            readOnly={editor === null}
            onRated={(next) => props.onRated(tech.id, next)}
            actions={
              editor === null
                ? undefined
                : (close) => (
                    <div className="tech-place">
                      {arranging === null || rowId === null || row.techs[0]?.id === tech.id ? null : (
                        <button
                          type="button"
                          className="text-button"
                          onClick={() => {
                            close();
                            arranging.drop({ kind: "tech", techId: tech.id, fromId: rowId, toId: rowId, afterId: null });
                          }}
                        >
                          左端にする
                        </button>
                      )}
                      <SubcategorySelect
                        label="別の小分類へ移す"
                        exceptId={rowId}
                        value={null}
                        onChange={(to) => {
                          close();
                          editor.moveTech(tech, rowId, to);
                        }}
                      />
                    </div>
                  )
            }
          />
        ))}
        {row.techs.length === 0 ? <span className="meta shelf-empty">まだ技術がありません</span> : null}
        {foldable ? (
          <button
            type="button"
            className="text-button shelf-more"
            aria-expanded={open}
            aria-label={`${row.label ?? category.name} ${open ? "を閉じる" : `の ほか ${row.techs.length - ROW_LIMIT} 件`}`}
            onClick={() => props.onToggleRow(rowKey)}
          >
            {open ? "閉じる" : `ほか ${row.techs.length - ROW_LIMIT}`}
          </button>
        ) : null}
      </div>
    </div>
  );
}

function EditableLabel(props: {
  category: OverviewCategory;
  subcategory: OverviewSubcategory;
  editor: ShelfEditor;
  upAfter: string | null | undefined;
  downAfter: string | undefined;
}) {
  const { category, subcategory, editor, upAfter, downAfter } = props;
  const [mode, setMode] = useState<"view" | "rename" | "remove">("view");
  const move = (afterId: string | null) => editor.placeSubcategory(subcategory.id, category.id ?? "", afterId);

  if (mode === "rename") {
    return (
      <div className="shelf-label">
        <NameField
          label="小分類の名前"
          initial={subcategory.name}
          onDone={(name) => {
            setMode("view");
            if (name !== null) {
              editor.rename("subcategories", subcategory, name);
            }
          }}
        />
      </div>
    );
  }
  return (
    <>
      {/* 上下の移動は横のメニューからもできるので、キーボードの順には入れない。 */}
      <span className="shelf-grip" data-grip="" aria-hidden="true" title="つかんで動かす">
        ⠿
      </span>
      <Text className="shelf-label">
        <Link to={`/subcategories/${subcategory.id}`} draggable={false}>
          {subcategory.name}
        </Link>
      </Text>
      <EditMenu label={`${subcategory.name} を編集`}>
        <Menu.Item onClick={() => setMode("rename")}>名前を変える</Menu.Item>
        {upAfter === undefined ? null : <Menu.Item onClick={() => move(upAfter)}>上へ</Menu.Item>}
        {downAfter === undefined ? null : <Menu.Item onClick={() => move(downAfter)}>下へ</Menu.Item>}
        <Menu.Item
          color="red"
          onClick={() => (subcategory.techs.length === 0 ? editor.removeSubcategory(subcategory, null) : setMode("remove"))}
        >
          消す
        </Menu.Item>
      </EditMenu>
      {mode === "remove" ? (
        <RemoveSubcategory
          subcategory={subcategory}
          categoryName={category.name}
          onClose={() => setMode("view")}
          onRemove={(moveTo) => {
            setMode("view");
            editor.removeSubcategory(subcategory, moveTo);
          }}
        />
      ) : null}
    </>
  );
}

function ShelfFoot(props: ShelfProps & { categoryId: string; arranging: ShelfEditor }) {
  const { category, categoryId, arranging } = props;
  const [adding, setAdding] = useState(false);
  const key = emptyKey(categoryId);
  const showsEmpty = props.openRows.includes(key);
  const empty = category.subcategories.filter((item) => item.techs.length === 0).length;
  if (adding) {
    return (
      <div className="shelf-foot">
        <NameField
          label="新しい小分類の名前"
          initial=""
          onDone={(name) => {
            setAdding(false);
            if (name === null) {
              return;
            }
            arranging.addSubcategory(categoryId, name);
            if (!showsEmpty) {
              props.onToggleRow(key);
            }
          }}
        />
      </div>
    );
  }
  return (
    <div className="shelf-foot">
      <button
        type="button"
        className="text-button"
        aria-label={`${category.name} に小分類を追加`}
        onClick={() => setAdding(true)}
      >
        + 小分類を追加
      </button>
      {empty === 0 ? null : (
        <button
          type="button"
          className="text-button"
          aria-expanded={showsEmpty}
          aria-label={`${category.name} の空の小分類 ${empty} 個を${showsEmpty ? "隠す" : "出す"}`}
          onClick={() => props.onToggleRow(key)}
        >
          {showsEmpty ? "空の小分類を隠す" : `空の小分類 ${empty}`}
        </button>
      )}
    </div>
  );
}

function EditMenu(props: { label: string; children: React.ReactNode }) {
  return (
    <Menu position="bottom-start" shadow="md" withinPortal>
      <Menu.Target>
        <ActionIcon className="shelf-menu" variant="subtle" color="gray" aria-label={props.label}>
          ⋯
        </ActionIcon>
      </Menu.Target>
      <Menu.Dropdown>{props.children}</Menu.Dropdown>
    </Menu>
  );
}

/** 技術の無い小分類を出しているかどうかを、開いた行と一緒に覚えるときの名前。 */
export function emptyKey(categoryId: string | null): string {
  return `${categoryId}/empty-rows`;
}

export function shelfRows(category: OverviewCategory, status: TechStatus | null, showsEmpty: boolean): Row[] {
  const loose = category.ungrouped ?? [];
  // 中身が 1 種類の大分類では、小分類名を出さない(FR-27)。
  const named = category.subcategoryCount !== 1 || loose.length > 0;
  const matching = (techs: OverviewTech[]) => techs.filter((tech) => status === null || tech.status === status);
  const rows = category.subcategories
    .map((item) => ({
      key: item.id,
      label: named ? item.name : null,
      subcategory: item,
      techs: matching(item.techs),
    }))
    .filter((row) => row.techs.length > 0 || showsEmpty);
  const ungrouped = matching(loose);
  if (ungrouped.length === 0) {
    return rows;
  }
  const label = category.subcategories.some((item) => item.techs.length > 0) ? "小分類なし" : null;
  return [...rows, { key: "ungrouped", label, subcategory: null, techs: ungrouped }];
}

export function uniqueTechs(groups: readonly { techs: readonly OverviewTech[] }[]): Map<string, OverviewTech> {
  return new Map(groups.flatMap((group) => group.techs).map((tech) => [tech.id, tech]));
}
