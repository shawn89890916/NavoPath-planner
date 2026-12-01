const brandAssetBase = import.meta.env.BASE_URL;

export function BrandWordmark({ className }: { className?: string }) {
  return <img
    className={className}
    src={`${brandAssetBase}navopath-wordmark.svg`}
    width={1600}
    height={639}
    alt="NavoPath"
  />;
}

export function BrandNavigationMark() {
  return <picture>
    <source media="(max-width: 640px)" srcSet={`${brandAssetBase}favicon.svg`} width={1024} height={1024} />
    <BrandWordmark />
  </picture>;
}
