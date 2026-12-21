import type { ReactNode } from "react";

const highlightClassName = "security-reference-highlight";

function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function normalizeSecurityReferences(
  references: readonly string[],
): string[] {
  const seen = new Set<string>();
  const normalized: string[] = [];

  for (const reference of references) {
    const value = reference.trim();
    if (!value) continue;
    const key = value.toUpperCase();
    if (seen.has(key)) continue;
    seen.add(key);
    normalized.push(value);
  }

  return normalized.sort((a, b) => b.length - a.length);
}

const patternCache = new Map<string, RegExp | null>();

function securityReferencePattern(references: readonly string[]) {
  const normalized = normalizeSecurityReferences(references);
  if (!normalized.length) return null;

  const key = normalized.map((reference) => reference.toUpperCase()).join("\0");
  if (patternCache.has(key)) return patternCache.get(key) ?? null;

  const pattern = new RegExp(
    `(^|[^\\p{L}\\p{N}_])((?:${normalized.map(escapeRegExp).join("|")}))(?![\\p{L}\\p{N}_])`,
    "giu",
  );
  if (patternCache.size > 50) patternCache.clear();
  patternCache.set(key, pattern);
  return pattern;
}

type SecurityReferenceMatch = {
  start: number;
  end: number;
  text: string;
};

function findSecurityReferenceMatches(
  text: string,
  references: readonly string[],
): SecurityReferenceMatch[] {
  const pattern = securityReferencePattern(references);
  if (!pattern) return [];

  return [...text.matchAll(pattern)].map((match) => {
    const value = match[2];
    const start = match.index + (match[1]?.length ?? 0);
    return { start, end: start + value.length, text: value };
  });
}

export function highlightSecurityText(
  text: string,
  references: readonly string[],
): ReactNode {
  const matches = findSecurityReferenceMatches(text, references);
  if (!matches.length) return text;

  const nodes: ReactNode[] = [];
  let cursor = 0;
  matches.forEach((match, index) => {
    const start = match.start;
    if (start > cursor) nodes.push(text.slice(cursor, start));
    nodes.push(
      <mark className={highlightClassName} key={`security-reference-${index}`}>
        {match.text}
      </mark>,
    );
    cursor = match.end;
  });
  if (cursor < text.length) nodes.push(text.slice(cursor));
  return nodes;
}

export function highlightSecurityHtml(
  html: string,
  references: readonly string[],
) {
  if (
    !securityReferencePattern(references) ||
    typeof document === "undefined"
  ) {
    return html;
  }

  const normalized = normalizeSecurityReferences(references);
  const textWithoutTags = html.replace(/<[^>]*>/g, "").toUpperCase();
  if (
    !normalized.some((reference) =>
      textWithoutTags.includes(reference.toUpperCase()),
    )
  ) {
    return html;
  }

  const template = document.createElement("template");
  template.innerHTML = html;
  const walker = document.createTreeWalker(
    template.content,
    NodeFilter.SHOW_TEXT,
  );
  const textNodes: Text[] = [];
  while (walker.nextNode()) textNodes.push(walker.currentNode as Text);
  if (!textNodes.length) return html;

  const combined = textNodes.map((node) => node.data).join("");
  const matches = findSecurityReferenceMatches(combined, references);
  if (!matches.length) return html;

  let offset = 0;
  for (const textNode of textNodes) {
    const nodeStart = offset;
    const nodeEnd = offset + textNode.data.length;
    offset = nodeEnd;
    const overlapping = matches.filter(
      (match) => match.end > nodeStart && match.start < nodeEnd,
    );
    if (!overlapping.length) continue;

    const fragment = document.createDocumentFragment();
    let cursor = 0;
    for (const match of overlapping) {
      const start = Math.max(match.start - nodeStart, 0);
      const end = Math.min(match.end - nodeStart, textNode.data.length);
      if (end <= start) continue;
      if (start > cursor) {
        fragment.append(
          document.createTextNode(textNode.data.slice(cursor, start)),
        );
      }
      const mark = document.createElement("mark");
      mark.className = highlightClassName;
      mark.textContent = textNode.data.slice(start, end);
      fragment.append(mark);
      cursor = end;
    }
    if (cursor < textNode.data.length) {
      fragment.append(document.createTextNode(textNode.data.slice(cursor)));
    }
    textNode.parentNode?.replaceChild(fragment, textNode);
  }

  return template.innerHTML;
}

type HastNode = {
  type: string;
  tagName?: string;
  value?: string;
  properties?: Record<string, unknown>;
  children?: HastNode[];
};

type HastTextLeaf = {
  parent: HastNode;
  index: number;
  node: HastNode;
};

const inlineTags = new Set([
  "a",
  "abbr",
  "b",
  "bdi",
  "bdo",
  "cite",
  "code",
  "data",
  "del",
  "dfn",
  "em",
  "i",
  "ins",
  "kbd",
  "mark",
  "q",
  "rp",
  "rt",
  "ruby",
  "s",
  "samp",
  "small",
  "span",
  "strong",
  "sub",
  "sup",
  "time",
  "u",
  "var",
]);

function isTextNode(node: HastNode) {
  return node.type === "text" && typeof node.value === "string";
}

function isInlineElement(node: HastNode) {
  return node.type === "element" && inlineTags.has(node.tagName ?? "");
}

function collectInlineTextLeaves(
  node: HastNode,
  parent: HastNode,
  index: number,
  leaves: HastTextLeaf[],
  references: readonly string[],
) {
  if (isTextNode(node)) {
    leaves.push({ parent, index, node });
    return;
  }
  if (!node.children?.length) return;

  if (node.type !== "element" || isInlineElement(node)) {
    node.children.forEach((child, childIndex) =>
      collectInlineTextLeaves(child, node, childIndex, leaves, references),
    );
    return;
  }

  transformHastContainer(node, references);
}

function hastTextNode(value: string): HastNode {
  return { type: "text", value };
}

function hastMarkNode(value: string): HastNode {
  return {
    type: "element",
    tagName: "mark",
    properties: { className: [highlightClassName] },
    children: [hastTextNode(value)],
  };
}

function replacementHastNodes(
  text: string,
  nodeStart: number,
  nodeEnd: number,
  matches: Array<{ start: number; end: number }>,
): HastNode[] | null {
  const overlapping = matches.filter(
    (match) => match.end > nodeStart && match.start < nodeEnd,
  );
  if (!overlapping.length) return null;

  const nodes: HastNode[] = [];
  let cursor = 0;
  for (const match of overlapping) {
    const start = Math.max(match.start - nodeStart, 0);
    const end = Math.min(match.end - nodeStart, text.length);
    if (end <= start) continue;
    if (start > cursor) nodes.push(hastTextNode(text.slice(cursor, start)));
    nodes.push(hastMarkNode(text.slice(start, end)));
    cursor = end;
  }
  if (cursor < text.length) nodes.push(hastTextNode(text.slice(cursor)));
  return nodes;
}

type HastReplacement = {
  index: number;
  nodes: HastNode[];
};

function addHastLeafReplacements(
  leaves: HastTextLeaf[],
  references: readonly string[],
  replacementsByParent: Map<HastNode, HastReplacement[]>,
) {
  if (!leaves.length) return;

  const combined = leaves.map((leaf) => leaf.node.value ?? "").join("");
  const matches = findSecurityReferenceMatches(combined, references);
  if (!matches.length) return;

  let offset = 0;
  for (const leaf of leaves) {
    const text = leaf.node.value ?? "";
    const replacement = replacementHastNodes(
      text,
      offset,
      offset + text.length,
      matches,
    );
    offset += text.length;
    if (!replacement) continue;
    const replacements = replacementsByParent.get(leaf.parent) ?? [];
    replacements.push({ index: leaf.index, nodes: replacement });
    replacementsByParent.set(leaf.parent, replacements);
  }
}

function applyHastReplacements(
  replacementsByParent: Map<HastNode, HastReplacement[]>,
) {
  for (const [parent, replacements] of replacementsByParent) {
    const ordered = [...replacements].sort((a, b) => b.index - a.index);
    for (const replacement of ordered) {
      parent.children?.splice(replacement.index, 1, ...replacement.nodes);
    }
  }
}

function transformHastContainer(
  parent: HastNode,
  references: readonly string[],
) {
  if (!parent.children?.length) return;

  const leafGroups: HastTextLeaf[][] = [];
  let inlineItems: Array<{
    node: HastNode;
    parent: HastNode;
    index: number;
  }> = [];
  const flushInlineItems = () => {
    if (!inlineItems.length) return;
    const leaves: HastTextLeaf[] = [];
    for (const item of inlineItems) {
      collectInlineTextLeaves(
        item.node,
        item.parent,
        item.index,
        leaves,
        references,
      );
    }
    leafGroups.push(leaves);
    inlineItems = [];
  };

  // Copy the child list because replacements are applied after traversal and
  // can change the number of direct children in this container.
  for (const [index, child] of [...parent.children].entries()) {
    if (child.type === "element" && !isInlineElement(child)) {
      flushInlineItems();
      transformHastContainer(child, references);
    } else {
      inlineItems.push({ node: child, parent, index });
    }
  }
  flushInlineItems();

  const replacementsByParent = new Map<HastNode, HastReplacement[]>();
  for (const leaves of leafGroups) {
    addHastLeafReplacements(leaves, references, replacementsByParent);
  }
  applyHastReplacements(replacementsByParent);
}

export function rehypeSecurityReferences(
  options: { references?: readonly string[] } = {},
) {
  const references = normalizeSecurityReferences(options.references ?? []);
  return (tree: unknown) => {
    if (!references.length) return;
    transformHastContainer(tree as HastNode, references);
  };
}
