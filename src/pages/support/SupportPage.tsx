import { useQuery, useQueryClient } from "@tanstack/react-query";
import { MessagesSquare, Plus, Send } from "lucide-react";
import { useCallback, useState } from "react";
import { useTranslation } from "react-i18next";

import { useMeQuery } from "@entities/session/api";
import { useCabinetSettingsQuery } from "@entities/shop/api";
import { getConversation, getTickets, openTicket, PAGE_SIZE, replyToTicket } from "@entities/support/api";
import { ApiError, getErrorMessage } from "@shared/api/http";
import { formatDateTime } from "@shared/lib/format";
import { Button } from "@shared/ui/Button";
import { Card } from "@shared/ui/Card";
import { ErrorCard } from "@shared/ui/ErrorCard";
import { FormError } from "@shared/ui/FormError";
import { Input } from "@shared/ui/Input";
import { OptionRow } from "@shared/ui/OptionRow";
import { PageEmpty } from "@shared/ui/PageEmpty";
import { Spinner } from "@shared/ui/Spinner";
import { PageHeader } from "@widgets/page-header/PageHeader";

const refresh = { retry: false, gcTime: 0, refetchInterval: 20000 } as const;

export function SupportPage() {
  const { t } = useTranslation();
  const settings = useCabinetSettingsQuery();
  const me = useMeQuery();
  const header = <PageHeader title={t("tickets.title")} backTo="/" />;
  if (settings.isError || me.isError) {
    const failed = settings.isError ? settings : me;
    return <>{header}<ErrorCard round error={failed.error} onRetry={() => void failed.refetch()} /></>;
  }
  if (!settings.data || !me.data) return <>{header}<Spinner size="page" /></>;
  if (!settings.data.support_tickets_enabled || me.data.role !== "USER" || me.data.is_review_account) {
    return <>{header}<PageEmpty icon={MessagesSquare} text={t("tickets.disabled")} /></>;
  }
  return <Tickets key={me.data.id} userId={me.data.id} />;
}

function Tickets({ userId }: { userId: number }) {
  const { t } = useTranslation();
  const [selected, select] = useState<number | "new" | null>(null);
  const [page, change] = useState(1);
  const back = useCallback(() => select(null), []);
  return (
    <>
      <PageHeader
        title={selected === "new" ? t("tickets.create") : t("tickets.title")}
        backTo="/"
        onBack={selected === null ? undefined : back}
      />
      {selected === null ? (
        <TicketList userId={userId} page={page} change={change} select={select} />
      ) : selected === "new" ? (
        <Composer sent={(id) => { change(1); select(id); }} />
      ) : (
        <Conversation id={selected} userId={userId} />
      )}
    </>
  );
}

function TicketList({ userId, page, change, select }: {
  userId: number;
  page: number;
  change: (page: number) => void;
  select: (id: number | "new") => void;
}) {
  const { t, i18n } = useTranslation();
  const query = useQuery({
    ...refresh,
    queryKey: ["support", userId, "list", page],
    queryFn: ({ signal }) => getTickets(page, signal),
  });
  if (query.isError) return <ErrorCard round error={query.error} onRetry={() => void query.refetch()} />;
  if (!query.data) return <Spinner size="page" />;
  const create = (
    <Button variant="glassSolid" onClick={() => select("new")}>
      <Plus className="size-4" />{t("tickets.create")}
    </Button>
  );
  if (!query.data.items.length && page === 1) {
    return <PageEmpty icon={MessagesSquare} text={t("tickets.empty")}>{create}</PageEmpty>;
  }
  return (
    <div className="flex flex-col gap-3">
      {create}
      {query.data.items.map((ticket) => (
        <OptionRow key={ticket.id} onClick={() => select(ticket.id)}>
          <span className="min-w-0">
            <span className="block truncate text-sm font-medium">#{ticket.id} · {ticket.subject}</span>
            <span className="text-xs text-muted-foreground">
              {ticket.closed ? t("tickets.closed") : ticket.answered ? t("tickets.answered") : t("tickets.waiting")}
              {" · "}{formatDateTime(ticket.updated_at, i18n.language)}
            </span>
          </span>
        </OptionRow>
      ))}
      <Pager page={page} total={query.data.total} change={change} />
    </div>
  );
}

function Conversation({ userId, id }: { userId: number; id: number }) {
  const { t, i18n } = useTranslation();
  const [page, change] = useState(1);
  const query = useQuery({
    ...refresh,
    queryKey: ["support", userId, "conversation", id, page],
    queryFn: ({ signal }) => getConversation(id, page, signal),
  });
  if (query.isError && (!query.data || query.error instanceof ApiError)) {
    return <ErrorCard round error={query.error} onRetry={() => void query.refetch()} />;
  }
  if (!query.data) return <Spinner size="page" />;
  const { ticket, items, total } = query.data;
  return (
    <div className="flex flex-col gap-3">
      <Card round className="flex flex-col gap-3">
        <h2 className="text-base font-semibold [overflow-wrap:anywhere]">#{id} · {ticket.subject}</h2>
        <Pager page={page} total={total} change={change} messages />
        {items.map((message) => (
          <div key={message.id} className={message.staff ? "mr-6 rounded-2xl bg-tint/[0.05] p-3" : "ml-6 rounded-2xl bg-primary/10 p-3"}>
            <p className="text-xs text-muted-foreground">
              {message.staff ? t("help.support") : t("tickets.you")} · {formatDateTime(message.created_at, i18n.language)}
            </p>
            <p className="mt-1 text-sm whitespace-pre-wrap [overflow-wrap:anywhere]">{message.body}</p>
          </div>
        ))}
        {ticket.closed && <p className="text-center text-sm text-muted-foreground">{t("tickets.closed")}</p>}
      </Card>
      {!ticket.closed && page === 1 && <Composer id={id} />}
    </div>
  );
}

function Composer({ id, sent }: { id?: number; sent?: (id: number) => void }) {
  const { t } = useTranslation();
  const client = useQueryClient();
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const valid = body.trim() && (id !== undefined || subject.trim().length >= 2);

  async function submit() {
    if (busy || !valid) return;
    setBusy(true);
    setError("");
    try {
      if (id === undefined) {
        const ticket = await openTicket(subject.trim(), body.trim());
        sent?.(ticket.id);
      } else {
        await replyToTicket(id, body.trim());
        setBody("");
      }
    } catch (err) {
      setError(getErrorMessage(err, t("errors.generic")));
    } finally {
      setBusy(false);
      void client.invalidateQueries({ queryKey: ["support"] });
    }
  }

  return (
    <Card round>
      <form className="flex flex-col gap-3" onSubmit={(event) => { event.preventDefault(); void submit(); }}>
        {id === undefined && (
          <label className="flex flex-col gap-1 text-sm">
            {t("tickets.subject")}
            <Input required minLength={2} maxLength={90} disabled={busy} value={subject}
              onChange={(event) => setSubject(event.target.value)} />
          </label>
        )}
        <label className="flex flex-col gap-1 text-sm">
          {t("tickets.message")}
          <textarea
            required rows={4} maxLength={3000} disabled={busy} value={body}
            className="glass-well rounded-2xl px-3.5 py-3 text-foreground outline-none focus:ring-1 focus:ring-primary"
            onChange={(event) => setBody(event.target.value)}
          />
        </label>
        <p className="text-xs text-muted-foreground">{t("tickets.privacy")}</p>
        {error && <FormError>{error}</FormError>}
        <Button type="submit" variant="glassSolid" disabled={busy || !valid}>
          <Send className="size-4" />{id === undefined ? t("tickets.send") : t("tickets.reply")}
        </Button>
      </form>
    </Card>
  );
}

function Pager({ page, total, change, messages = false }: {
  page: number;
  total: number;
  change: (page: number) => void;
  messages?: boolean;
}) {
  const { t } = useTranslation();
  if (page === 1 && total <= PAGE_SIZE) return null;
  return (
    <div className="flex flex-wrap justify-between gap-2">
      <Button variant="glass" disabled={page === 1} onClick={() => change(page - 1)}>
        {messages ? t("tickets.newer") : t("tickets.previous")}
      </Button>
      <Button variant="glass" disabled={page * PAGE_SIZE >= total} onClick={() => change(page + 1)}>
        {messages ? t("tickets.older") : t("tickets.next")}
      </Button>
    </div>
  );
}
