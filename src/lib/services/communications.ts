import { Communication } from "@/models/Communication";
import { Lead } from "@/models/Lead";
import { Prospect } from "@/models/Prospect";

export type CommInput = {
  entityType: "prospect" | "lead";
  entityId: string;
  direction: "outbound" | "inbound";
  channel: "email" | "phone" | "whatsapp" | "meeting" | "note";
  subject?: string;
  body?: string;
  at?: Date;
};
export type Outcome<T> = ({ ok: true } & T) | { ok: false; status: number; error: string };

// Records something the owner did or received. The app sends nothing. An outbound contact (anything except
// a private note) is refused for a prospect marked do not contact.
export async function logCommunication(input: CommInput): Promise<Outcome<{ id: string }>> {
  const Model = input.entityType === "prospect" ? Prospect : Lead;
  const entity = await Model.findById(input.entityId).select(input.entityType === "prospect" ? "status" : "_id").lean();
  if (!entity) return { ok: false, status: 404, error: "Not found" };
  const contacting = input.direction === "outbound" && input.channel !== "note";
  if (contacting && input.entityType === "prospect" && (entity as { status?: string }).status === "do_not_contact") {
    return { ok: false, status: 409, error: "This prospect is marked do not contact." };
  }
  const at = input.at ?? new Date();
  const doc = await Communication.create({ ...input, at });
  if (contacting) {
    // $max keeps the latest contact date even when the owner logs an older one afterwards.
    await Model.updateOne({ _id: input.entityId }, { $max: { lastContactedAt: at } });
  }
  return { ok: true, id: String(doc._id) };
}

export async function listCommunications(entityType: "prospect" | "lead", entityId: string, limit = 50) {
  const rows = await Communication.find({ entityType, entityId }).sort({ at: -1, _id: -1 }).limit(limit).lean();
  return rows.map((r) => ({ id: String(r._id), direction: r.direction as string, channel: r.channel as string, subject: (r.subject as string) ?? "", body: (r.body as string) ?? "", at: r.at as Date }));
}
