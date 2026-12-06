export interface UserOut {
  id: string;
  email: string;
  username: string;
  avatar_url: string | null;
  github_id: number | null;
  has_github_connected: boolean;
  created_at: string;
}

export interface TokenResponse {
  access_token: string;
  refresh_token: string;
  token_type: "bearer";
  expires_in: number;
  user: UserOut;
}

export interface LoginPayload {
  email: string;
  password: string;
}

export interface RegisterPayload {
  email: string;
  username: string;
  password: string;
}
