import { apiGet, apiPost } from "@shared/api/http";

interface Ticket {
  id: number;
  subject: string;
  closed: boolean;
  answered: boolean;
  updated_at: string;
}

interface Message {
  id: number;
  staff: boolean;
  body: string;
  created_at: string;
}

interface Page<T> {
  items: T[];
  total: number;
}

const base = "/support/tickets/me";
export const PAGE_SIZE = 20;

export function getTickets(page: number, signal: AbortSignal) {
  return apiGet<Page<Ticket>>(`${base}?page=${page}&page_size=${PAGE_SIZE}`, signal);
}

export function getConversation(id: number, page: number, signal: AbortSignal) {
  return apiGet<Page<Message> & { ticket: Ticket }>(`${base}/${id}?page=${page}&page_size=${PAGE_SIZE}`, signal);
}

export function openTicket(subject: string, body: string) {
  return apiPost<Ticket, { subject: string; body: string }>(base, { subject, body });
}

export function replyToTicket(id: number, body: string) {
  return apiPost<null, { body: string }>(`${base}/${id}/messages`, { body });
}
