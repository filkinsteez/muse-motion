export type ConnectionKind = 'figma' | 'mcp';

export type ConnectionAuthType = 'oauth' | 'bearer' | 'api_key' | 'pat' | 'none';

export interface ConnectionSecretPayload {
  accessToken?: string;
  refreshToken?: string;
  expiresAt?: number;
  clientId?: string;
  clientSecret?: string;
  tokenEndpoint?: string;
  headers?: Record<string, string>;
}

export interface DiscoveredMcpTool {
  name: string;
  title?: string;
  description?: string;
  inputSchema?: Record<string, unknown>;
}

export interface ConnectionMetadata {
  accountHandle?: string;
  accountEmail?: string;
  accountImgUrl?: string;
  preset?: string;
  serverInfo?: { name?: string; version?: string };
  tools?: DiscoveredMcpTool[];
  lastTestedAt?: string;
  lastError?: string | null;
  scope?: string;
}

export interface StoredConnection {
  id: string;
  userId: string;
  kind: ConnectionKind;
  name: string;
  serverUrl: string | null;
  authType: ConnectionAuthType;
  headerName: string | null;
  encryptedSecret: string | null;
  metadata: ConnectionMetadata;
  createdAt: string;
  updatedAt: string;
}

export interface PublicConnection {
  id: string;
  kind: ConnectionKind;
  name: string;
  serverUrl: string | null;
  authType: ConnectionAuthType;
  headerName: string | null;
  hasSecret: boolean;
  secretPreview: string | null;
  tokenExpiresAt: number | null;
  metadata: ConnectionMetadata;
  createdAt: string;
  updatedAt: string;
}

export interface StoredApiKey {
  id: string;
  userId: string;
  name: string;
  prefix: string;
  tokenHash: string;
  lastUsedAt: string | null;
  createdAt: string;
  revokedAt: string | null;
}

export interface PublicApiKey {
  id: string;
  name: string;
  prefix: string;
  lastUsedAt: string | null;
  createdAt: string;
  revokedAt: string | null;
}

export interface UpsertConnectionInput {
  id: string;
  userId: string;
  kind: ConnectionKind;
  name: string;
  serverUrl?: string | null;
  authType: ConnectionAuthType;
  headerName?: string | null;
  encryptedSecret?: string | null;
  metadata?: ConnectionMetadata;
}

export interface ConnectionsStore {
  listConnections(userId: string, kind?: ConnectionKind): Promise<StoredConnection[]>;
  getConnection(userId: string, id: string): Promise<StoredConnection | null>;
  getFigmaConnection(userId: string): Promise<StoredConnection | null>;
  upsertConnection(input: UpsertConnectionInput): Promise<StoredConnection>;
  updateConnectionMetadata(
    userId: string,
    id: string,
    patch: Partial<ConnectionMetadata>,
  ): Promise<StoredConnection | null>;
  updateConnectionSecret(
    userId: string,
    id: string,
    encryptedSecret: string | null,
    extra?: { authType?: ConnectionAuthType; metadata?: Partial<ConnectionMetadata> },
  ): Promise<StoredConnection | null>;
  deleteConnection(userId: string, id: string): Promise<boolean>;
  deleteFigmaConnection(userId: string): Promise<boolean>;

  listApiKeys(userId: string): Promise<StoredApiKey[]>;
  createApiKey(input: {
    id: string;
    userId: string;
    name: string;
    prefix: string;
    tokenHash: string;
  }): Promise<StoredApiKey>;
  verifyApiKey(rawToken: string): Promise<{ key: StoredApiKey; userId: string } | null>;
  revokeApiKey(userId: string, id: string): Promise<boolean>;
}
