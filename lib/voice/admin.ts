import "server-only";
import { getCommentAdminIdentity } from "@/lib/comment-admin";

// Voice management uses the same current site session and role as other admin APIs.
export const getVoiceAdminIdentity = getCommentAdminIdentity;
