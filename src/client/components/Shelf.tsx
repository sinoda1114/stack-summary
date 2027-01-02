import { ActionIcon, Menu, Text, Title } from "@mantine/core";
import { useState } from "react";
import { Link } from "react-router";
import type { TechStatus } from "../../shared/labels";
import type { ShelfEditor } from "../hooks/useShelfEditor";
import type { StarOrder } from "../hooks/useStarOrder";
import { knownNames } from "../known-names";
import {
  emptyKey,
  uniqueTechs,
  type OverviewCategory,
  type OverviewSubcategory,
  type OverviewTech,
  type ShelfRow as Row,
} from "../shelf";
import { CategoryIcon } from "./CategoryIcon";
import { NameField } from "./NameField";
import { RemoveSubcategory } from "./RemoveSubcategory";
import { RemoveTech } from "./RemoveTech";
import { SubcategorySelect } from "./SubcategorySelect";
import { TechItem } from "./TechItem";
import { TouchTechItem, type TouchActions } from "./TouchTechItem";

const ROW_LIMIT = 5;

type ShelfProps = {
  category: OverviewCategory;
  rows: Row[];
  filtering: boolean;
  /** 既定から切り替えた行。技術の行は開いた状態、空の小分類は隠した状態が既定。 */
  toggledRows: readonly string[];
  onToggleRow: (key: string) => void;
  onStars: (tech: OverviewTech, stars: number, byKeyboard: boolean) => void;
  onRated: (tech: OverviewTech, status: TechStatus) => void;
  onMenu: (techId: string, at: { x: number; y: number }, openPlace: () => void, detail: boolean) => void;
  starOrder: StarOrder;
  editor: ShelfEditor;
  /** スマホ幅での付け方。広い幅では null。 */
  touch: TouchActions | null;
  /** 全部の技術が見えていて、分類を編集できるとき。 */
  arrangeable: boolean;
};

/** 全体図の大分類 1 つ。小分類 1 つを 1 行にする。 */
export function Shelf(props: ShelfProps) {
  const { category, rows, editor } = props;
  const [renaming, setRenaming] = useState(false);
  const categoryId = category.id;
  const arranging = props.arrangeable && categoryId !== null ? editor : null;
  const owned = rows.flatMap((row) => (row.subcategory === null ? [] : [row.subcategory.id]));
  return (
    <section className="shelf" data-category={categoryId ?? ""}>
      <div className="shelf-head">
        <CategoryIcon categoryId={categoryId} />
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
  const { category, row, editor, arranging, filtering, starOrder } = props;
  const { subcategory } = row;
  const rowKey = `${category.id}/${row.key}`;
  const open = !props.toggledRows.includes(rowKey);
  const foldable = !filtering && row.techs.length > ROW_LIMIT;
  const visible = foldable && !open ? row.techs.slice(0, ROW_LIMIT) : row.techs;
  const rowId = subcategory?.id ?? null;
  return (
    <div
      className="shelf-row"
      data-row={rowId ?? ""}
      onPointerEnter={(event) => starOrder.onRowPointer(event.pointerType, true)}
      onPointerLeave={(event) => starOrder.onRowPointer(event.pointerType, false)}
    >
      {subcategory === null || arranging === null ? (
        row.label === null ? null : (
          <Text className="shelf-label">
            {subcategory === null ? (
              row.label
            ) : (
              <>
                <Link to={`/subcategories/${subcategory.id}`}>{row.label}</Link>
                {filtering ? null : <KnownNames subcategory={subcategory} />}
              </>
            )}
          </Text>
        )
      ) : (
        <EditableLabel
          named={row.label !== null}
          category={category}
          subcategory={subcategory}
          editor={arranging}
          upAfter={props.upAfter}
          downAfter={props.downAfter}
        />
      )}
      <div className="shelf-techs">
        {visible.map((tech) =>
          props.touch !== null ? (
            <TouchTechItem key={tech.id} tech={tech} touch={props.touch} />
          ) : (
            <TechItem
              key={tech.id}
              tech={tech}
              onStars={(stars, byKeyboard) => props.onStars(tech, stars, byKeyboard)}
              onPanel={starOrder.onPanel}
              onRated={(next) => props.onRated(tech, next)}
              onMenu={(at, openPlace, detail) => props.onMenu(tech.id, at, openPlace, detail)}
              actions={(close) => (
                <div className="tech-place">
                  <SubcategorySelect
                    label="別の小分類へ移す"
                    exceptId={rowId}
                    value={null}
                    onChange={(to) => {
                      close();
                      editor.moveTech(tech, rowId, to);
                    }}
                  />
                  {rowId === null ? null : (
                    <SubcategorySelect
                      label="別の小分類にも並べる"
                      exceptId={rowId}
                      value={null}
                      onChange={(to) => {
                        close();
                        editor.addPlace(tech, to);
                      }}
                    />
                  )}
                  <RemoveTech
                    tech={tech}
                    from={subcategory}
                    onUnplace={(from) => {
                      close();
                      editor.unplaceTech(tech, from);
                    }}
                    onRemove={() => {
                      close();
                      editor.removeTech(tech);
                    }}
                  />
                </div>
              )}
            />
          ),
        )}
        {row.techs.length === 0 ? <span className="meta shelf-empty">まだ技術がありません</span> : null}
        {foldable ? (
          <button
            type="button"
            className="text-button shelf-fold"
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

/** 絞り込み中は小分類の技術が一部しか届かず、登録済みの名前を除けないので、呼ぶ側で出さない。 */
function KnownNames({ subcategory }: { subcategory: OverviewSubcategory }) {
  const names = knownNames(
    subcategory.id,
    subcategory.techs.map((tech) => tech.name),
  );
  return names.length === 0 ? null : <span className="shelf-known">{names.join("、")} など</span>;
}

function EditableLabel(props: {
  /** 名前を出さない行(FR-27)でも、取っ手とメニューは出す。 */
  named: boolean;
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
      {props.named ? (
        <Text className="shelf-label">
          <Link to={`/subcategories/${subcategory.id}`} draggable={false}>
            {subcategory.name}
          </Link>
          <KnownNames subcategory={subcategory} />
        </Text>
      ) : null}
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
  const showsEmpty = props.toggledRows.includes(key);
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
