const files = import.meta.glob<string>("./gateway-logos/*.{png,svg}", { eager: true, import: "default" });

// keyed by gateway type: ./gateway-logos/YOOKASSA.png -> YOOKASSA
const GATEWAY_LOGOS: Readonly<Record<string, string>> = Object.fromEntries(
  Object.entries(files).map(([path, url]) => [path.slice("./gateway-logos/".length).replace(/\.\w+$/, ""), url]),
);

const methodFiles = import.meta.glob<string>("./method-logos/*.{png,svg}", { eager: true, import: "default" });

// a method's own mark where one exists (./method-logos/SBP.svg -> SBP); the rest show their gateway's
const METHOD_LOGOS: Readonly<Record<string, string>> = {
  YOO_MONEY: GATEWAY_LOGOS.YOOMONEY,
  ...Object.fromEntries(
    Object.entries(methodFiles).map(([path, url]) => [path.slice("./method-logos/".length).replace(/\.\w+$/, ""), url]),
  ),
};

export function paymentLogo(gatewayType: string | null, method?: string | null): string | undefined {
  return (method ? METHOD_LOGOS[method] : undefined) ?? (gatewayType ? GATEWAY_LOGOS[gatewayType] : undefined);
}
