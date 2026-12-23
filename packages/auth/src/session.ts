export type SessionLike = {
  userId: string;
  expiresAt: Date;
};

export function isActiveSession(
  session: SessionLike | null,
  now: Date = new Date(),
): session is SessionLike {
  return session !== null && session.expiresAt.getTime() > now.getTime();
}
