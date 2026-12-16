const expected = "https://qbfqiruwgyaxbzdyshdf.supabase.co";
const base = process.env.VITE_NAVO_ANNOUNCEMENT_URL;
const publicKey = process.env.VITE_NAVO_ANNOUNCEMENT_PUBLIC_KEY;
if (base !== expected || !/^sb_publishable_[A-Za-z0-9_-]+$/.test(publicKey || "")) {
  console.error("Desktop announcement publication requires the production announcement URL and a dedicated publishable key (not an auth or service key).");
  process.exit(1);
}
const response = await fetch(expected + "/rest/v1/rpc/active_navopath_announcement?p_platform=desktop", {
  method: "HEAD", headers: { apikey: publicKey },
  redirect: "error", signal: AbortSignal.timeout(15000),
});
if (!response.ok) {
  console.error("Desktop announcement public endpoint rejected the published configuration (HTTP " + response.status + ").");
  process.exit(1);
}
console.log("Verified desktop announcement public endpoint without reading notice content.");
