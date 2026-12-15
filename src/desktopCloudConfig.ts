// Public Supabase configuration for packaged versions of NavoPath.
export const publishedDesktopCloud = {
  origin: "https://qbfqiruwgyaxbzdyshdf.supabase.co",
  publishableKey: "sb_publishable_DnuiXiQgN4wL1UnkZHo22Q_leznkhKr",
} as const;

export function nativeCloudCredentials(production: boolean, desktop: boolean) {
  return production && desktop ? publishedDesktopCloud : null;
}

export function cloudEmailCallback(page: URL, upstreamOrigin: string, desktop: boolean, kind: "1" | "recovery") {
  const webPage = page.protocol === "https:" || page.protocol === "http:";
  const origin = desktop || !webPage
    ? upstreamOrigin === publishedDesktopCloud.origin ? "https://app.navopath.com" : "https://navopath.com"
    : page.origin;
  return new URL(`/app?auth_callback=${kind}`, origin).toString();
}
