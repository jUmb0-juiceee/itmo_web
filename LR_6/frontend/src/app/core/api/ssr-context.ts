import type {User} from '../auth/auth.models';

/** Exists only for one HTTP request; never serialized to TransferState. */
export interface SsrContext {
  address: string;
  identity?: {sessionId: string; value: Promise<User>};
}
declare module 'node:http' {
  interface IncomingMessage { lr6?: {user: User | null; context: SsrContext}; }
}
