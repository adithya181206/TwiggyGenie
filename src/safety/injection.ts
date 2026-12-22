const CONTROL_CHARS_RE = /[\u0000-\u001F\u007F]/g;

/**
 * Sanitizes restaurant or dish names before returning them to MCP clients, UI, or the LLM.
 * Restaurant descriptions are NEVER sent to the LLM or MCP clients.
 */
export function sanitizeName(raw: string, maxLength = 80): string {
  const cleaned = raw
    .replace(CONTROL_CHARS_RE, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (cleaned.length <= maxLength) return cleaned;
  return `${cleaned.slice(0, maxLength - 1).trimEnd()}…`;
}

/**
 * Derives semantic tags/categories from restaurant cuisine and dish name
 * since the dataset dishes have no category or description fields.
 */
export function deriveDishTags(cuisine: string, dishName: string): string[] {
  const tags = new Set<string>();
  const c = cuisine.toLowerCase();
  const n = dishName.toLowerCase();

  if (c) tags.add(c);
  if (c.includes("dessert")) tags.add("dessert");
  if (c.includes("chinese")) tags.add("chinese");
  if (c.includes("biryani")) tags.add("biryani");
  if (c.includes("south indian")) tags.add("south indian");
  if (c.includes("north indian")) tags.add("north indian");
  if (c.includes("street food")) tags.add("street food");
  if (c.includes("healthy")) tags.add("healthy");
  if (c.includes("seafood")) tags.add("seafood");

  const keywordTags: Array<[RegExp, string[]]> = [
    [
      /\b(gulab|jamun|halwa|kheer|payasam|brownie|cake|ice cream|kulfi|rasmalai|laddu|ladoo|jalebi|dessert|sweet|pastry|pudding|mousse|tiramisu|rabri|barfi|custard|chikki|rasgulla|peda|sandesh|falooda|phirni|shrikhand|sheera|mysore pak)\b/,
      ["dessert", "sweet"],
    ],
    [/\b(biryani|pulao|khichdi|fried rice|rice)\b/, ["rice", "main"]],
    [/\b(dosa|idli|vada|uttapam|upma|pongal|appam|sambar)\b/, ["south indian", "tiffin"]],
    [/\b(noodles|manchurian|hakka|schezwan|chilli|momos|spring roll|dimsum|chowmein)\b/, ["chinese"]],
    [/\b(paneer|butter masala|tikka|dal|roti|naan|paratha|korma|kadai|chole|rajma)\b/, ["north indian", "main"]],
    [/\b(chaat|pani puri|bhel|sev puri|samosa|kachori|pav bhaji|vada pav|pakora)\b/, ["street food", "snack"]],
    [/\b(salad|bowl|smoothie|soup|quinoa|oats|grilled|steamed)\b/, ["healthy", "light"]],
    [/\b(prawn|fish|crab|pomfret|surmai|lobster|squid|seafood)\b/, ["seafood"]],
    [/\b(lassi|chai|coffee|tea|juice|shake|nimbu|soda|buttermilk)\b/, ["beverage"]],
  ];

  for (const [pattern, mapped] of keywordTags) {
    if (pattern.test(n)) {
      for (const tag of mapped) tags.add(tag);
    }
  }

  return [...tags];
}
