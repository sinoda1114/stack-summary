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

type Place = { categoryId: string | null; subcategoryIds: string[] };

type Draft = Place & { tags: Record<TagKind, string[]> };

export function TechClassification<T extends TechClassificationFields>(props: {
  tech: T;
  readOnly: boolean;
  saving: boolean;
  setSaving: (saving: boolean) => void;
  onSaved: (tech: T) => void;
}) {
  const { tech, saving, setSaving } = props;
  const [categories, setCategories] = useState<Category[]>([]);
  const [subcategories, setSubcategories] = useState<Subcategory[]>([]);
  // 変えた項目だけを持つ。画面を開いた後で変わった値を、ほかの項目の保存のついでに戻さない。
  const [placeDraft, setPlaceDraft] = useState<Place | null>(null);
  const [tagDrafts, setTagDrafts] = useState<Partial<Draft["tags"]>>({});
  const [loaded, setLoaded] = useState(false);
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

  const saved = draftOf(tech);
  const tagsOf = (kind: TagKind) => tagDrafts[kind] ?? saved.tags[kind];
  const draft: Draft = {
    ...saved,
    ...placeDraft,
    tags: { topic: tagsOf("topic"), vendor: tagsOf("vendor"), project: tagsOf("project") },
  };
  const patch = changes(saved, draft);

  function chooseCategory(categoryId: string | null): void {
    if (categoryId === draft.categoryId) {
      return;
    }
    if (categoryId === saved.categoryId) {
      setPlaceDraft(null);
      return;
    }
    const placed = subcategories.some(
      (item) => item.categoryId === categoryId && draft.subcategoryIds.includes(item.id),
    );
    setPlaceDraft({ categoryId, subcategoryIds: placed ? draft.subcategoryIds : [] });
  }

  function chooseSubcategories(subcategoryIds: string[]): void {
    const place = { categoryId: draft.categoryId, subcategoryIds };
    setPlaceDraft(samePlace(saved, place) ? null : place);
  }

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
    setPlaceDraft(null);
    setTagDrafts({});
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
        onChange={chooseCategory}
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
        onChange={chooseSubcategories}
      />
      {TAG_KINDS.map((kind) => (
        <TagsInput
          key={kind}
          label={`${TAG_KIND_LABELS[kind]}のタグ`}
          disabled={saving}
          splitChars={[]}
          value={draft.tags[kind]}
          onChange={(names) => setTagDrafts({ ...tagDrafts, [kind]: sameMembers(saved.tags[kind], names) ? undefined : names })}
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
  if (!samePlace(saved, draft)) {
    patch.categoryId = draft.categoryId;
    patch.subcategoryIds = draft.subcategoryIds;
  }
  if (TAG_KINDS.some((kind) => !sameMembers(saved.tags[kind], draft.tags[kind]))) {
    patch.tags = TAG_KINDS.flatMap((kind) => draft.tags[kind].map((name) => ({ name, kind })));
  }
  return patch;
}

function samePlace(left: Place, right: Place): boolean {
  return left.categoryId === right.categoryId && sameMembers(left.subcategoryIds, right.subcategoryIds);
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
