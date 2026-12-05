import { useMutation } from "@tanstack/react-query";
import { useId, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";

import { BrandMark } from "@entities/appearance/BrandMark";
import { useShownLegalLocale } from "@entities/legal/api";
import { LegalNotice } from "@entities/legal/LegalNotice";
import { authApi, completeLogin } from "@features/auth/api";
import { getErrorMessage } from "@shared/api/http";
import { wasSessionExpired } from "@shared/api/tokens";
import { Button } from "@shared/ui/Button";
import { FormError } from "@shared/ui/FormError";
import { Input } from "@shared/ui/Input";
import { FullScreen } from "@widgets/full-screen/FullScreen";

// not linked from /login: the shop hands this address to a payment provider's reviewer
export function ReviewSignInPage() {
  const { t } = useTranslation();
  const formId = useId();
  const legal = useShownLegalLocale();
  const [login, setLogin] = useState("");
  const [password, setPassword] = useState("");
  // signing in flips the session; GuestOnly then navigates on
  const signIn = useMutation({
    mutationFn: () => authApi.review(login.trim(), password, legal),
    onSuccess: completeLogin,
  });

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    signIn.mutate();
  };

  return (
    <FullScreen>
      <BrandMark className="size-14 text-primary" />
      {/* the customers' sign-in screen, the issued login and password in place of its ways in */}
      <div className="mb-2">
        <h1 className="text-xl font-bold tracking-tight">{t("auth.title")}</h1>
        <p className="mt-2.5 text-sm text-muted-foreground">{t("auth.subtitle")}</p>
        {wasSessionExpired() && <p className="mt-2 text-xs text-muted-foreground">{t("auth.sessionExpired")}</p>}
      </div>
      <form id={formId} onSubmit={onSubmit} className="flex w-full flex-col gap-2">
        <Input
          name="login"
          required
          autoComplete="username"
          placeholder={t("auth.reviewLogin")}
          value={login}
          onChange={(event) => setLogin(event.target.value)}
          className="w-full"
        />
        <Input
          name="password"
          type="password"
          required
          autoComplete="current-password"
          placeholder={t("auth.reviewPassword")}
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          className="w-full"
        />
        <Button type="submit" form={formId} variant="glassAccent" className="w-full" disabled={signIn.isPending}>
          {t("common.continue")}
        </Button>
        {signIn.isError && <FormError>{getErrorMessage(signIn.error, t("errors.generic"))}</FormError>}
      </form>
      <LegalNotice kinds={["USER_AGREEMENT", "PRIVACY_POLICY"]} message="loginNotice" />
    </FullScreen>
  );
}
