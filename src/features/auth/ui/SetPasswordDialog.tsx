import { useMutation, useQueryClient } from "@tanstack/react-query";
import { KeyRound } from "lucide-react";
import { useId, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";

import { savePassword } from "@features/auth/api";
import { getErrorMessage } from "@shared/api/http";
import { Button } from "@shared/ui/Button";
import { FormError } from "@shared/ui/FormError";
import { Input } from "@shared/ui/Input";
import { DialogFooter, Modal } from "@shared/ui/Modal";
import { SuccessMessage } from "@shared/ui/SuccessCheck";

// the backend's own rule: length only
const MIN_LENGTH = 8;

/** The new password, typed twice, then the done notice. The current one isn't asked: a forgotten password is
 *  replaced here after signing in another way. */
export function SetPasswordDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const formId = useId();
  const [password, setPassword] = useState("");
  const [repeat, setRepeat] = useState("");
  const [invalid, setInvalid] = useState<"password.tooShort" | "password.mismatch" | null>(null);
  const [done, setDone] = useState(false);
  const save = useMutation({ mutationFn: () => savePassword(password) });

  const close = () => {
    setPassword("");
    setRepeat("");
    setInvalid(null);
    save.reset();
    onClose();
  };
  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    const problem =
      password.length < MIN_LENGTH ? "password.tooShort" : password !== repeat ? "password.mismatch" : null;
    setInvalid(problem);
    if (problem) return;
    save.mutate(undefined, {
      onSuccess: () => {
        // the profile's row turns from "set" to "change"
        void queryClient.invalidateQueries({ queryKey: ["me"] });
        close();
        setDone(true);
      },
    });
  };
  return (
    <>
      <Modal narrow icon={KeyRound} open={open} onClose={close} title={t("profile.password")}>
        <form id={formId} onSubmit={onSubmit} className="flex w-full flex-col gap-2">
          <p className="pb-1 text-sm text-muted-foreground">{t("password.hint", { min: MIN_LENGTH })}</p>
          <Input
            type="password"
            autoComplete="new-password"
            placeholder={t("password.new")}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            aria-invalid={invalid === "password.tooShort"}
            className="w-full"
          />
          <Input
            type="password"
            autoComplete="new-password"
            placeholder={t("password.repeat")}
            value={repeat}
            onChange={(e) => setRepeat(e.target.value)}
            aria-invalid={invalid === "password.mismatch"}
            className="w-full"
          />
          {invalid && <FormError className="px-3 text-left">{t(invalid, { min: MIN_LENGTH })}</FormError>}
          {save.isError && <FormError>{getErrorMessage(save.error, t("errors.generic"))}</FormError>}
          <DialogFooter>
            <Button variant="glass" onClick={close}>
              {t("common.cancel")}
            </Button>
            <Button type="submit" form={formId} variant="glassAccent" disabled={save.isPending}>
              {t("common.save")}
            </Button>
          </DialogFooter>
        </form>
      </Modal>
      <Modal narrow bare icon={KeyRound} open={done} onClose={() => setDone(false)} title={t("profile.password")}>
        <SuccessMessage hint={t("password.savedHint")}>{t("password.saved")}</SuccessMessage>
        <Button variant="glass" size="lg" className="mt-6 w-full" onClick={() => setDone(false)}>
          {t("common.continue")}
        </Button>
      </Modal>
    </>
  );
}
