type EngagementSettings = {
  coreEngagementEnabled?: boolean;
  featureEngagementEnabled?: boolean;
  extensions?: {
    installed?: Record<string, { enabled: boolean }>;
    removed?: Record<string, string>;
  };
};

/** Settings normalization already removes installed entries superseded by a tombstone. */
export function resolveEngagementPreference(settings?: EngagementSettings | null): boolean {
  const id = "official:engagement";
  const extensions = settings?.extensions;
  return settings?.coreEngagementEnabled ?? extensions?.installed?.[id]?.enabled
    ?? (!extensions?.removed?.[id] && settings?.featureEngagementEnabled === true);
}
