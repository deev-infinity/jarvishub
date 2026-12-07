export type BlackboxContentType =
  | "url"
  | "json"
  | "code_error"
  | "checklist"
  | "idea";

export interface BlackboxClassification {
  detectedType: BlackboxContentType;
  label: string;
  urls: string[];
  checklistItems: string[];
  suggestedTitle: string;
  summary: string;
}

const URL_REGEX = /https?:\/\/[^\s<>"')]+/gi;

export function classifyBlackboxContent(rawText: string): BlackboxClassification {
  const clean = rawText.trim();
  const urls = Array.from(new Set(clean.match(URL_REGEX) ?? []));
  const lines = clean
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const checklistItems = lines
    .filter((l) => /^(?:[-*•]\s+|\d+[.)]\s+|\[[ xX]?\]\s+)/.test(l))
    .map((l) =>
      l.replace(/^(?:[-*•]\s+|\d+[.)]\s+|\[[ xX]?\]\s+)/, "").trim()
    )
    .filter(Boolean);

  // Check JSON
  if (
    (clean.startsWith("{") && clean.endsWith("}")) ||
    (clean.startsWith("[") && clean.endsWith("]"))
  ) {
    try {
      JSON.parse(clean);
      return {
        detectedType: "json",
        label: "JSON-данные",
        urls,
        checklistItems,
        suggestedTitle: "JSON-конфиг / структура",
        summary: `Валидный JSON (${clean.length} симв.)`,
      };
    } catch {
      // fall through
    }
  }

  // Check URL-focused snippet
  if (urls.length > 0 && lines.length <= 3 && clean.length < 300) {
    return {
      detectedType: "url",
      label: urls.length > 1 ? `Ссылки (${urls.length})` : "Веб-ссылка",
      urls,
      checklistItems,
      suggestedTitle:
        urls.length === 1
          ? `Ссылка: ${urls[0].replace(/^https?:\/\//i, "").slice(0, 48)}`
          : `Подборка ссылок (${urls.length})`,
      summary: `Обнаружено ссылок: ${urls.length}`,
    };
  }

  // Check Code / Stack trace / Error
  const looksLikeCodeOrError =
    /(?:Error:|Exception|TypeError|SyntaxError|Traceback|panicked at|error\[E\d+\]|at\s+\S+:\d+|\bfunction\b|\bconst\b|\bimport\b|\basync\b|\bpub fn\b|=>|\{\s*$|;\s*$)/m.test(
      clean
    );
  if (looksLikeCodeOrError) {
    const firstLine = lines[0]?.slice(0, 52) || "Фрагмент кода / ошибки";
    return {
      detectedType: "code_error",
      label: "Код / Ошибка",
      urls,
      checklistItems,
      suggestedTitle: `Разбор: ${firstLine}`,
      summary: `Код или лог ошибки (${lines.length} строк)`,
    };
  }

  // Check Checklist / Multi-point tasks
  if (checklistItems.length >= 2) {
    return {
      detectedType: "checklist",
      label: `Список / Чек-лист (${checklistItems.length})`,
      urls,
      checklistItems,
      suggestedTitle: checklistItems[0].slice(0, 56) || "Чек-лист задач",
      summary: `Пунктов чек-листа: ${checklistItems.length}`,
    };
  }

  // Fallback: raw voice note / idea / text -> extract candidate bullets from sentences
  const candidateSentences = clean
    .split(/(?<=[.!?])\s+|\r?\n/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 4);

  const firstTitle =
    (lines[0] || clean).replace(/[#*_`]/g, "").trim().slice(0, 58) ||
    "Идея / Конспект";

  return {
    detectedType: "idea",
    label: "Заметка / Идея",
    urls,
    checklistItems:
      checklistItems.length > 0 ? checklistItems : candidateSentences.slice(0, 6),
    suggestedTitle: firstTitle,
    summary: `Текст (${clean.length} симв., тезисов: ${candidateSentences.length})`,
  };
}

export function structureBlackboxMarkdown(
  rawText: string,
  options?: {
    title?: string;
    outputKind?: "note" | "spec" | "checklist" | "auto";
  }
): {
  title: string;
  markdown: string;
  checklistItems: string[];
  classification: BlackboxClassification;
} {
  const classification = classifyBlackboxContent(rawText);
  const title = options?.title?.trim() || classification.suggestedTitle;
  const outputKind =
    options?.outputKind && options.outputKind !== "auto"
      ? options.outputKind
      : classification.detectedType === "checklist"
      ? "checklist"
      : classification.detectedType === "idea" && rawText.trim().length > 140
      ? "spec"
      : "note";

  const sections: string[] = [
    `# ${title}`,
    `> Тип: **${classification.label}** • ${classification.summary}`,
  ];

  if (classification.urls.length > 0) {
    sections.push(
      "## Ссылки\n" + classification.urls.map((u) => `- ${u}`).join("\n")
    );
  }

  if (classification.detectedType === "json") {
    const pretty = JSON.stringify(JSON.parse(rawText.trim()), null, 2);
    sections.push("## Структура JSON\n```json\n" + pretty + "\n```");
  } else if (classification.detectedType === "code_error") {
    sections.push("## Код / Лог ошибки\n```\n" + rawText.trim() + "\n```");
    sections.push(
      "## Чек-лист разбора\n- [ ] Проверить первопричину и воспроизведение\n- [ ] Внести исправление и прогнать тесты"
    );
  } else if (outputKind === "spec") {
    sections.push(`## Контекст и цель\n${rawText.trim()}`);
    if (classification.checklistItems.length > 0) {
      sections.push(
        "## План реализации / Чек-лист\n" +
          classification.checklistItems.map((c) => `- [ ] ${c}`).join("\n")
      );
    }
  } else if (outputKind === "checklist") {
    const items =
      classification.checklistItems.length > 0
        ? classification.checklistItems
        : [rawText.trim()];
    sections.push(
      "## Чек-лист\n" + items.map((c) => `- [ ] ${c}`).join("\n")
    );
  } else {
    sections.push(`## Заметка\n${rawText.trim()}`);
  }

  return {
    title,
    markdown: sections.join("\n\n"),
    checklistItems: classification.checklistItems,
    classification,
  };
}
