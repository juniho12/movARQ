// Mirrors the Postgres schema (see supabase/migrations). Kept in sync by hand for the MVP.

export type JobMode = 'single' | 'tour' | 'light';

export type JobStatus =
  | 'queued'
  | 'processing'
  | 'merging'
  | 'completed'
  | 'failed';

export type SegmentStatus = 'queued' | 'processing' | 'completed' | 'failed';

export type MovementType = 'dolly' | 'travelling' | 'drone';

export type UserRole = 'user' | 'admin';

export interface Profile {
  id: string;
  credits: number;
  logo_url: string | null;
  role: UserRole;
  is_active: boolean;
  email: string | null;
  owner_id: string | null;
  created_at: string;
}

export interface Plan {
  id: string;
  name: string;
  monthly_credits: number;
  credit_allowance_cents: number;
  price_cents: number;
  seats: number;
  active: boolean;
  sort: number;
}

export interface CreditPack {
  id: string;
  name: string;
  credits: number;
  price_cents: number;
  active: boolean;
  sort: number;
}

export interface Subscription {
  id: string;
  user_id: string;
  plan_id: string;
  status: string;
  current_period_end: string | null;
  created_at: string;
}

export interface CreditLedgerEntry {
  id: string;
  user_id: string;
  delta: number;
  balance_after: number;
  reason: string;
  created_at: string;
}

export interface VideoJob {
  id: string;
  user_id: string;
  mode: JobMode;
  source_image_urls: string[];
  prompt: string;
  movement_type: MovementType | null;
  model: string;
  resolution: string;
  status: JobStatus;
  output_video_url: string | null;
  error: string | null;
  created_at: string;
  updated_at: string;
}

export type PresentationItem =
  | { type: 'image'; path: string }
  | { type: 'video'; job_id: string };

export interface Presentation {
  id: string;
  user_id: string;
  title: string;
  client: string | null;
  logo_url: string | null;
  video_job_ids: string[];
  extra_render_paths: string[];
  items: PresentationItem[];
  created_at: string;
}

export interface JobSegment {
  id: string;
  job_id: string;
  seq: number;
  start_image_url: string;
  end_image_url: string;
  fal_request_id: string | null;
  status: SegmentStatus;
  output_video_url: string | null;
  created_at: string;
}
