const files = import.meta.glob<string>("./gateway-logos/*.{png,svg}", { eager: true, import: "default" });

// keyed by gateway type: ./gateway-logos/YOOKASSA.png -> YOOKASSA
const GATEWAY_LOGOS: Readonly<Record<string, string>> = Object.fromEntries(
  Object.entries(files).map(([path, url]) => [path.slice("./gateway-logos/".length).replace(/\.\w+$/, ""), url]),
);

// a method's own mark where one exists; the rest show their gateway's
const METHOD_LOGOS: Readonly<Record<string, string>> = { YOO_MONEY: GATEWAY_LOGOS.YOOMONEY };

export function paymentLogo(gatewayType: string | null, method?: string | null): string | undefined {
  return (method ? METHOD_LOGOS[method] : undefined) ?? (gatewayType ? GATEWAY_LOGOS[gatewayType] : undefined);
}
