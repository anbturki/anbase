export interface RedisSetOptions {
  pxMs?: number;
}

/**
 * Internal to @anbase/cache - not part of the package's public surface.
 * Deliberately smaller than a general-purpose Redis client contract: no
 * hash ops, no raw TTL commands, because redisCache (the only caller) never
 * needs them. If a second anbase package ever needs Redis transport, that's
 * the trigger to extract this into its own port-owning package rather than
 * exporting it from here speculatively.
 */
export interface RedisTransportPort {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, options?: RedisSetOptions): Promise<void>;
  del(key: string): Promise<void>;
  exists(key: string): Promise<boolean>;
  /** Closes the connection, if the transport holds one. Never wipes stored keys. */
  close(): void;
}
