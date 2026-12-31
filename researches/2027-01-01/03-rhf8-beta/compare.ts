// 같은 폼 코드를 React Hook Form 7.95와 8.0.0-beta.7에서 돌려 달라지는 동작을 비교한다.
import { Window } from "happy-dom";

const window = new Window();
Object.assign(globalThis, {
  window,
  document: window.document,
  HTMLElement: window.HTMLElement,
  Event: window.Event,
  IS_REACT_ACT_ENVIRONMENT: true,
});

const React = await import("react");
const { createRoot } = await import("react-dom/client");
const h = React.createElement;
const v7: any = await import("rhf7");
const v8: any = await import("rhf8");

const warnings: string[] = [];
console.error = (...args: unknown[]) => void warnings.push(String(args[0]));

/** 폼을 그리고 훅이 돌려준 값을 넘겨준다. */
async function mount(rhf: any, options: object, Body: (props: { form: any; rhf: any }) => React.ReactNode) {
  const box = document.createElement("div");
  document.body.appendChild(box);
  let form: any;
  function App() {
    form = rhf.useForm(options);
    void form.formState.dirtyFields;
    void form.formState.isDirty;
    return h(Body, { form, rhf });
  }
  await React.act(async () => createRoot(box as any).render(h(App)));
  return { box, form: () => form };
}

const rows: Array<[string, string, string]> = [];
async function compare(name: string, test: (rhf: any) => Promise<string>) {
  const results: string[] = [];
  for (const rhf of [v7, v8]) {
    try {
      results.push(await test(rhf));
    } catch (e) {
      results.push(`오류: ${(e as Error).message}`);
    }
  }
  rows.push([name, results[0], results[1]]);
}

const items = [{ id: "sku-1", name: "사과" }, { id: "sku-2", name: "배" }];

await compare("행의 모양", async (rhf) => {
  let fields: any[] = [];
  await mount(rhf, { defaultValues: { items } }, ({ form }) => {
    fields = rhf.useFieldArray({ control: form.control, name: "items" }).fields;
    return null;
  });
  return Object.keys(fields[0]).join(", ");
});

await compare("화면에서 field.id로 서버 id 읽기", async (rhf) => {
  let fields: any[] = [];
  await mount(rhf, { defaultValues: { items } }, ({ form }) => {
    fields = rhf.useFieldArray({ control: form.control, name: "items" }).fields;
    return null;
  });
  const id = (fields[0].value ?? fields[0]).id;
  return id === "sku-1" ? "sku-1 (서버 값)" : "임의의 UUID로 덮임";
});

await compare("v7 코드 그대로: key={field.id}, {field.name}", async (rhf) => {
  warnings.length = 0;
  const { box } = await mount(rhf, { defaultValues: { items } }, ({ form }) => {
    const { fields } = rhf.useFieldArray({ control: form.control, name: "items" });
    return fields.map((f: any, i: number) => h("p", { key: f.id }, f.name, h("input", form.register(`items.${i}.name`))));
  });
  const keyWarning = warnings.some((w) => w.includes("key"));
  return `이름 "${box.textContent}", key 경고 ${keyWarning ? "있음" : "없음"}`;
});

for (const [label, keyOf] of [["key={field.id}", (f: any) => f.id], ["key={field.key ?? field.id}", (f: any) => f.key ?? f.id]] as const) {
  await compare(`첫 행 삭제 뒤 남은 행의 메모(비제어 입력), ${label}`, async (rhf) => {
    let remove: (i: number) => void = () => {};
    const { box } = await mount(rhf, { defaultValues: { items } }, ({ form }) => {
      const array = rhf.useFieldArray({ control: form.control, name: "items" });
      remove = array.remove;
      return array.fields.map((f: any) => h("input", { key: keyOf(f), className: "memo" }));
    });
    const inputs = box.querySelectorAll("input");
    inputs[0].value = "사과 메모";
    inputs[1].value = "배 메모";
    await React.act(async () => remove(0));
    return [...box.querySelectorAll("input")].map((i) => i.value).join(", ");
  });
}

await compare("문자열 배열 [\"a\",\"b\"]을 useFieldArray로", async (rhf) => {
  let fields: any[] = [];
  let form: any;
  await mount(rhf, { defaultValues: { tags: ["a", "b"] } }, (p) => {
    form = p.form;
    fields = rhf.useFieldArray({ control: form.control, name: "tags" }).fields;
    return fields.map((f, i) => h("input", { key: f.key ?? f.id, ...form.register(`tags.${i}`) }));
  });
  return JSON.stringify(fields.map((f) => ("value" in f ? f.value : Object.fromEntries(Object.entries(f).filter(([k]) => k !== "id")))));
});

await compare("비운 날짜 입력 (valueAsDate)", async (rhf) => {
  const m = await mount(rhf, { defaultValues: { due: "" } }, ({ form }) => h("input", { type: "date", ...form.register("due", { valueAsDate: true }) }));
  let data: any;
  await React.act(async () => { await m.form().handleSubmit((d: any) => void (data = d))(); });
  return String(data.due);
});

await compare("watch(콜백)", async (rhf) => {
  let calls = 0;
  const m = await mount(rhf, { defaultValues: { name: "" } }, ({ form }) => h("input", form.register("name")));
  m.form().watch(() => calls++);
  await React.act(async () => m.form().setValue("name", "kim"));
  return `${calls}번 불림`;
});

await compare("없는 필드에 setValue(\"memo\", undefined)", async (rhf) => {
  const m = await mount(rhf, { defaultValues: { name: "" } }, ({ form }) => h("input", form.register("name")));
  await React.act(async () => m.form().setValue("memo", undefined));
  return `키 ${"memo" in m.form().getValues() ? "생김" : "없음"}`;
});

for (const [name, a, b] of rows) console.log(`${name}\n  v7: ${a}\n  v8: ${b}`);
process.exit(0);
