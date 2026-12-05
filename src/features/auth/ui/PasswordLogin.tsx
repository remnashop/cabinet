import { useMutation } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";

import { useShownLegalLocale } from "@entities/legal/api";
import { authApi, completeLogin, type CaptchaConfig } from "@features/auth/api";
import { CaptchaWidget } from "@features/auth/ui/CaptchaWidget";
import { emailError } from "@features/auth/ui/EmailLogin";
import { getErrorMessage } from "@shared/api/http";
import { Button } from "@shared/ui/Button";
import { FormError } from "@shared/ui/FormError";
import { Input } from "@shared/ui/Input";

/** Email and the password set in the profile. It only signs in: an account is made by the other ways in. */
export function PasswordLogin({ captcha = null }: { captcha?: CaptchaConfig | null }) {
  const { t } = useTranslation();
  const legal = useShownLegalLocale();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [invalid, setInvalid] = useState<ReturnType<typeof emailError>>(null);
  const [captchaToken, setCaptchaToken] = useState<string | null>(null);
  const [captchaRound, setCaptchaRound] = useState(0);
  const captchaMissing = captcha !== null && captchaToken === null;

  // signing in flips the session; GuestOnly on /login then navigates to ?next=
  const signIn = useMutation({
    mutationFn: () =>
      authApi.passwordSignIn(email.trim(), password, captchaToken ?? undefined, legal).then(completeLogin),
    // the token is spent either way
    onSettled: () => captcha && setCaptchaRound((round) => round + 1),
  });

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    signIn.mutate();
  };
  return (
    <form onSubmit={onSubmit} className="flex w-full flex-col gap-2">
      <Input
        type="email"
        required
        autoComplete="email"
        placeholder={t("auth.emailPlaceholder")}
        value={email}
        onChange={(e) => {
          setEmail(e.target.value);
          // re-checked while typing once shown, gone when the value passes
          if (invalid) setInvalid(emailError(e.target));
        }}
        onInvalid={(e) => {
          e.preventDefault();
          setInvalid(emailError(e.currentTarget));
        }}
        aria-invalid={invalid !== null}
        className="w-full"
      />
      {invalid && <FormError className="px-3 text-left">{t(invalid)}</FormError>}
      <Input
        type="password"
        autoComplete="current-password"
        placeholder={t("auth.passwordPlaceholder")}
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        className="w-full"
      />
      {captcha && <CaptchaWidget config={captcha} round={captchaRound} onToken={setCaptchaToken} />}
      <Button
        type="submit"
        variant="glassAccent"
        className="w-full"
        disabled={!password || signIn.isPending || captchaMissing}
      >
        {t("auth.verify")}
      </Button>
      {signIn.isError && <FormError>{getErrorMessage(signIn.error, t("errors.generic"))}</FormError>}
    </form>
  );
}
