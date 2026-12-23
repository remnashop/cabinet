import { useState } from "react";

import { useAppearanceQuery } from "@entities/appearance/api";
import { BrandLogo } from "@shared/ui/BrandLogo";

export function BrandMark({ className }: { className?: string }) {
  const logoUrl = useAppearanceQuery().data?.logoUrl;
  // The cached logo may be gone. A fresh appearance gives us a new URL to try.
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  if (!logoUrl || logoUrl === failedUrl) return <BrandLogo className={className} />;
  return (
    <img key={logoUrl} src={logoUrl} alt="" className={`object-contain ${className ?? ""}`} onError={() => setFailedUrl(logoUrl)} />
  );
}
