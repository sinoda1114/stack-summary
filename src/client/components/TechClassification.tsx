import { Button, MultiSelect, Select, Stack, TagsInput, Text } from "@mantine/core";
import { useEffect, useState } from "react";
import { requestJson } from "../api";

const TAG_KIND_LABELS = { topic: "話題", vendor: "ベンダー", project: "プロジェクト" } as const;

type TagKind = keyof typeof TAG_KIND_LABELS;

const TAG_KINDS: readonly TagKind[] = ["topic", "vendor", "project"];

export type TechClassificationFields = {
  id: string;
  categoryId: string | null;
  subcategoryIds: string[];
  tags: { name: string; kind: TagKind; source: "user" | "model" }[];
};

type Category = { id: string; name: string };
type Subcategory = { id: string; name: string; categoryId: string };

type Draft = {
  categoryId: string | null;
  subcategoryIds: string[];
  tags: Record<TagKind, string[]>;
};

export function TechClassification<T extends TechClassificationFields>(props: {
  tech: T;
  readOnly: boolean;
  onSaved: (tech: T) => void;
}) {
  const { tech } = props;
  const [categories, setCategories] = useState<Category[]>([]);
  const [subcategories, setSubcategories] = useState<Subcategory[]>([]);
  const [draft, setDraft] = useState(() => draftOf(tech));
  const [loaded, setLoaded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    let current = true;
    void Promise.all([
      requestJson<Category[]>("/api/categories"),
      requestJson<Subcategory[]>("/api/subcategories"),
    ]).then(([categoryResult, subcategoryResult]) => {
      if (!current) {
        return;
      }
      if (!categoryResult.success || !subcategoryResult.success) {
        setNotice("分類の一覧を取得できませんでした");
        return;
      }
      setCategories(categoryResult.data);
      setSubcategories(subcategoryResult.data);
      setLoaded(true);
    });
    return () => {
      current = false;
    };
  }, []);

  const modelTags = tech.tags.filter((tag) => tag.source === "model");
  const modelTagLine =
    modelTags.length === 0 ? null : (
      <Text className="meta">
        AI が付けたタグ {modelTags.map((tag) => `${tag.name}（${TAG_KIND_LABELS[tag.kind]}）`).join("、")}
      </Text>
    );

  if (props.readOnly) {
    return (
      <Stack gap="xs">
        {notice === null ? null : <Text className="note">{notice}</Text>}
        {loaded ? <Text>分類 {classificationText(tech, categories, subcategories)}</Text> : null}
        {TAG_KINDS.map((kind) => {
          const names = draftOf(tech).tags[kind];
          return names.length === 0 ? null : (
            <Text key={kind}>
              {TAG_KIND_LABELS[kind]} {names.join("、")}
            </Text>
          );
        })}
        {modelTagLine}
      </Stack>
    );
  }

  const patch = changes(draftOf(tech), draft);

  async function save(): Promise<void> {
    setSaving(true);
    setNotice(null);
    const result = await requestJson<T>(`/api/techs/${tech.id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(patch),
    });
    setSaving(false);
    if (!result.success) {
      setNotice(result.error.message);
      return;
    }
    setDraft(draftOf(result.data));
    setNotice("分類とタグを保存しました");
    props.onSaved(result.data);
  }

  return (
    <Stack className="form">
      <Select
        label="大分類"
        placeholder="未分類"
        clearable
        allowDeselect={false}
        disabled={saving || !loaded}
        data={categories.map((category) => ({ value: category.id, label: category.name }))}
        value={draft.categoryId}
        onChange={(categoryId) => {
          if (categoryId !== draft.categoryId) {
            const placed = subcategories.some(
              (item) => item.categoryId === categoryId && draft.subcategoryIds.includes(item.id),
            );
            setDraft({ ...draft, categoryId, subcategoryIds: placed ? draft.subcategoryIds : [] });
          }
        }}
      />
      <MultiSelect
        label="小分類"
        searchable
        disabled={saving || !loaded || draft.categoryId === null}
        data={mainFirst(categories, draft.categoryId).map((category) => ({
          group: category.name,
          items: subcategories
            .filter((subcategory) => subcategory.categoryId === category.id)
            .map((subcategory) => ({ value: subcategory.id, label: subcategory.name })),
        }))}
        value={draft.subcategoryIds}
        onChange={(subcategoryIds) => setDraft({ ...draft, subcategoryIds })}
      />
      {TAG_KINDS.map((kind) => (
        <TagsInput
          key={kind}
          label={`${TAG_KIND_LABELS[kind]}のタグ`}
          disabled={saving}
          splitChars={[]}
          value={draft.tags[kind]}
          onChange={(names) => setDraft({ ...draft, tags: { ...draft.tags, [kind]: names } })}
        />
      ))}
      {modelTagLine}
      <Button variant="filled" disabled={saving || Object.keys(patch).length === 0} onClick={() => void save()}>
        分類とタグを保存
      </Button>
      {notice === null ? null : (
        <Text className="note" role="status">
          {notice}
        </Text>
      )}
    </Stack>
  );
}

function draftOf(tech: TechClassificationFields): Draft {
  const names = (kind: TagKind) =>
    tech.tags.filter((tag) => tag.source === "user" && tag.kind === kind).map((tag) => tag.name);
  return {
    categoryId: tech.categoryId,
    subcategoryIds: tech.subcategoryIds,
    tags: { topic: names("topic"), vendor: names("vendor"), project: names("project") },
  };
}

// 送った項目は出所が利用者になる。触っていない項目は送らない。
function changes(saved: Draft, draft: Draft) {
  const patch: {
    categoryId?: string | null;
    subcategoryIds?: string[];
    tags?: { name: string; kind: TagKind }[];
  } = {};
  if (
    saved.categoryId !== draft.categoryId ||
    !sameMembers(saved.subcategoryIds, draft.subcategoryIds)
  ) {
    patch.categoryId = draft.categoryId;
    patch.subcategoryIds = draft.subcategoryIds;
  }
  if (TAG_KINDS.some((kind) => !sameMembers(saved.tags[kind], draft.tags[kind]))) {
    patch.tags = TAG_KINDS.flatMap((kind) => draft.tags[kind].map((name) => ({ name, kind })));
  }
  return patch;
}

function sameMembers(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && left.every((item) => right.includes(item));
}

function classificationText(
  tech: TechClassificationFields,
  categories: readonly Category[],
  subcategories: readonly Subcategory[],
): string {
  if (tech.categoryId === null) {
    return "未分類";
  }
  const placed = subcategories.filter((item) => tech.subcategoryIds.includes(item.id));
  return mainFirst(categories, tech.categoryId)
    .flatMap((category) => {
      const names = placed.filter((item) => item.categoryId === category.id).map((item) => item.name);
      if (names.length > 0) {
        return [`${category.name} / ${names.join("、")}`];
      }
      return category.id === tech.categoryId ? [category.name] : [];
    })
    .join(" と ");
}

/** 技術の大分類を先頭に、残りを決めた順に並べる。 */
function mainFirst(categories: readonly Category[], mainId: string | null): Category[] {
  return [...categories].sort((left, right) => Number(right.id === mainId) - Number(left.id === mainId));
}
