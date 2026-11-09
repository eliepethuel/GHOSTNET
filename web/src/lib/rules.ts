/**
 * Règles du jeu affichées dans l'ordre de mission et le guide.
 * Mêmes valeurs que les constantes en haut de backend/app/main.py.
 */
export const RULES = {
  startCredits: 50,
  dailyCredits: 10,
  messageCredits: 2,
  messageCreditsCap: 20,
  accuseCooldownHours: 12,
  unmaskPoints: 300,
  unmaskCredits: 100,
  wrongPoints: 50,
  wrongCredits: 50,
  exposedPoints: 100,
  surviveDayPoints: 50,
  surviveEndPoints: 200,
  bountyMin: 10,
  tools: { PING: 5, SCAN: 15, TRACE: 25, FIREWALL: 30, HONEYPOT: 20 } as Record<string, number>,
} as const;

/** Coût d'un outil : celui annoncé par le serveur s'il est connu, sinon la valeur par défaut. */
export const toolCost = (tool: string, fromServer?: Record<string, { cost?: number }>): number =>
  Math.trunc(Number(fromServer?.[tool]?.cost ?? RULES.tools[tool] ?? 0));
