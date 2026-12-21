function sanitizeCharacter(raw: unknown, upgrades: Record<string, number>): CharacterConfig {
  return sanitizeCharacterConfig(raw, upgrades);
}
