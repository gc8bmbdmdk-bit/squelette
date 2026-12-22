import type { Participant, Role } from './types';

/**
 * Protocole entre le navigateur et le serveur de table (un WebSocket par participant).
 *  - Trames binaires : synchro Yjs. [varUint 0][varString nomDuDoc][message y-protocols/sync]
 *  - Trames texte : messages de contrôle JSON (ci-dessous).
 */
export const BIN_SYNC = 0;

/** Noms des documents Yjs d'une table. */
export const DOC_PUBLIC = 'public';
export const DOC_MJ = 'mj';
export const playerDoc = (participantId: string) => `joueur:${participantId}`;

export type ServerMessage =
  | { t: 'hello'; me: Participant; participants: Participant[]; docs: string[]; sessionActive: boolean; readToken: string; tableName: string }
  | { t: 'participants'; participants: Participant[]; sessionActive: boolean; docs: string[] }
  | { t: 'ephemeral'; from: string; data: EphemeralData }
  | { t: 'error'; message: string };

export type ClientMessage = { t: 'ephemeral'; data: EphemeralData } | { t: 'ping' };

/** Événements fugaces, jamais enregistrés : pointeur (ping), règle de mesure partagée. */
export type EphemeralData =
  | { kind: 'ping'; x: number; y: number; color: string; pseudo: string }
  | { kind: 'measure'; points: { x: number; y: number }[] | null; color: string }
  /** Bruitage joué chez tous (touches 1 à 9 du MJ). */
  | { kind: 'sfx'; soundId: string; fileId: string | null; name: string; volume: number };

/** Codes de fermeture WebSocket propres à l'appli. */
export const CLOSE_ROLE_CHANGED = 4001;
export const CLOSE_KICKED = 4003;
export const CLOSE_BAD_KEY = 4004;

export type AdminAction =
  | { action: 'role'; participantId: string; role: Role }
  | { action: 'kick'; participantId: string }
  | { action: 'session'; active: boolean }
  | { action: 'seatLink'; participantId: string }
  | { action: 'rename'; name: string };

export interface CreateTableResponse { tableId: string; key: string; participantId: string }
export interface JoinResponse { key: string; participantId: string }

export interface ExportManifest {
  format: 'squelette';
  version: 1;
  exportedAt: string;
  tableName: string;
  mjLink: string;
  participants: Participant[];
  /** États Yjs encodés en base64, par nom de document. */
  docs: Record<string, string>;
  files: { id: string; type: string }[];
}

export interface ImportRequest {
  tableName: string;
  participants: Participant[];
  docs: Record<string, string>;
  /** Siège (id) qui devient celui de la personne qui importe. */
  mjParticipantId: string;
}
