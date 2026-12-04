// GENERADO — no editar a mano. Se regenera con `npm run types:db`.
//
// Correrlo DESPUÉS de cada migración que cambie columnas: este archivo es el
// espejo del esquema real y lo que hace que `columns()` pueda validar los
// .select() (ver src/lib/supabase/columns.ts para el porqué).

export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.15"
  }
  public: {
    Tables: {
      acquisition_channels: {
        Row: {
          active: boolean
          agent_id: string | null
          archived_at: string | null
          asks_fit_questions: boolean | null
          channel_type: string
          created_at: string
          email_sequence_id: string | null
          hosted_page: Json | null
          id: string
          metadata: Json
          name: string
          public_id: string
          slug: string
          tenant_id: string
        }
        Insert: {
          active?: boolean
          agent_id?: string | null
          archived_at?: string | null
          asks_fit_questions?: boolean | null
          channel_type: string
          created_at?: string
          email_sequence_id?: string | null
          hosted_page?: Json | null
          id?: string
          metadata?: Json
          name: string
          public_id: string
          slug: string
          tenant_id: string
        }
        Update: {
          active?: boolean
          agent_id?: string | null
          archived_at?: string | null
          asks_fit_questions?: boolean | null
          channel_type?: string
          created_at?: string
          email_sequence_id?: string | null
          hosted_page?: Json | null
          id?: string
          metadata?: Json
          name?: string
          public_id?: string
          slug?: string
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "acquisition_channels_agent_id_fkey"
            columns: ["agent_id"]
            isOneToOne: false
            referencedRelation: "agents"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "acquisition_channels_email_sequence_id_fkey"
            columns: ["email_sequence_id"]
            isOneToOne: false
            referencedRelation: "email_sequences"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "acquisition_channels_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      agent_email_drafts: {
        Row: {
          body: string
          created_at: string
          id: string
          lead_id: string
          subject: string
          tenant_id: string
        }
        Insert: {
          body: string
          created_at?: string
          id?: string
          lead_id: string
          subject: string
          tenant_id: string
        }
        Update: {
          body?: string
          created_at?: string
          id?: string
          lead_id?: string
          subject?: string
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "agent_email_drafts_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "leads"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "agent_email_drafts_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "leads_list"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "agent_email_drafts_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      agent_idempotency_keys: {
        Row: {
          created_at: string
          key: string
          request_hash: string
          response_body: Json | null
          response_status: number | null
          state: string
          tenant_id: string
        }
        Insert: {
          created_at?: string
          key: string
          request_hash: string
          response_body?: Json | null
          response_status?: number | null
          state?: string
          tenant_id: string
        }
        Update: {
          created_at?: string
          key?: string
          request_hash?: string
          response_body?: Json | null
          response_status?: number | null
          state?: string
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "agent_idempotency_keys_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      agent_rate_limits: {
        Row: {
          bucket: string
          count: number
          token_id: string
          window_start: string
        }
        Insert: {
          bucket: string
          count?: number
          token_id: string
          window_start: string
        }
        Update: {
          bucket?: string
          count?: number
          token_id?: string
          window_start?: string
        }
        Relationships: [
          {
            foreignKeyName: "agent_rate_limits_token_id_fkey"
            columns: ["token_id"]
            isOneToOne: false
            referencedRelation: "agent_tokens"
            referencedColumns: ["id"]
          },
        ]
      }
      agent_tokens: {
        Row: {
          bot_user_id: string
          created_at: string
          expires_at: string
          id: string
          last_used_at: string | null
          name: string
          revoked_at: string | null
          scopes: string[]
          tenant_id: string
          token_hash: string
          token_prefix: string
        }
        Insert: {
          bot_user_id: string
          created_at?: string
          expires_at: string
          id?: string
          last_used_at?: string | null
          name: string
          revoked_at?: string | null
          scopes?: string[]
          tenant_id: string
          token_hash: string
          token_prefix: string
        }
        Update: {
          bot_user_id?: string
          created_at?: string
          expires_at?: string
          id?: string
          last_used_at?: string | null
          name?: string
          revoked_at?: string | null
          scopes?: string[]
          tenant_id?: string
          token_hash?: string
          token_prefix?: string
        }
        Relationships: [
          {
            foreignKeyName: "agent_tokens_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      agents: {
        Row: {
          accent_color: string
          active: boolean
          avatar_initials: string
          cover_photo_cutout: boolean
          cover_photo_url: string | null
          created_at: string | null
          description: string | null
          email: string
          email_signature: string | null
          id: string
          language: string
          languages: string[]
          name: string
          phone: string | null
          sender_local_part: string | null
          specialty: string | null
          tenant_id: string
          user_id: string | null
        }
        Insert: {
          accent_color: string
          active?: boolean
          avatar_initials: string
          cover_photo_cutout?: boolean
          cover_photo_url?: string | null
          created_at?: string | null
          description?: string | null
          email: string
          email_signature?: string | null
          id: string
          language: string
          languages: string[]
          name: string
          phone?: string | null
          sender_local_part?: string | null
          specialty?: string | null
          tenant_id: string
          user_id?: string | null
        }
        Update: {
          accent_color?: string
          active?: boolean
          avatar_initials?: string
          cover_photo_cutout?: boolean
          cover_photo_url?: string | null
          created_at?: string | null
          description?: string | null
          email?: string
          email_signature?: string | null
          id?: string
          language?: string
          languages?: string[]
          name?: string
          phone?: string | null
          sender_local_part?: string | null
          specialty?: string | null
          tenant_id?: string
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "agents_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      ai_briefings: {
        Row: {
          agent_id: string | null
          created_at: string
          id: string
          lead_id: string
          next_action: string | null
          next_action_when: string | null
          read: string | null
          reason: string | null
          score_at: number | null
          status_at: string | null
          talking_points: Json
          tenant_id: string
          watch_out: string | null
        }
        Insert: {
          agent_id?: string | null
          created_at?: string
          id?: string
          lead_id: string
          next_action?: string | null
          next_action_when?: string | null
          read?: string | null
          reason?: string | null
          score_at?: number | null
          status_at?: string | null
          talking_points?: Json
          tenant_id: string
          watch_out?: string | null
        }
        Update: {
          agent_id?: string | null
          created_at?: string
          id?: string
          lead_id?: string
          next_action?: string | null
          next_action_when?: string | null
          read?: string | null
          reason?: string | null
          score_at?: number | null
          status_at?: string | null
          talking_points?: Json
          tenant_id?: string
          watch_out?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "ai_briefings_agent_id_fkey"
            columns: ["agent_id"]
            isOneToOne: false
            referencedRelation: "agents"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_briefings_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "leads"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_briefings_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "leads_list"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_briefings_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      ai_usage_events: {
        Row: {
          agent_id: string | null
          cache_creation_tokens: number
          cache_read_tokens: number
          cost_usd: number
          created_at: string
          feature: string
          id: string
          input_tokens: number
          metadata: Json | null
          model: string
          output_tokens: number
          tenant_id: string | null
          user_id: string | null
        }
        Insert: {
          agent_id?: string | null
          cache_creation_tokens?: number
          cache_read_tokens?: number
          cost_usd?: number
          created_at?: string
          feature: string
          id?: string
          input_tokens?: number
          metadata?: Json | null
          model: string
          output_tokens?: number
          tenant_id?: string | null
          user_id?: string | null
        }
        Update: {
          agent_id?: string | null
          cache_creation_tokens?: number
          cache_read_tokens?: number
          cost_usd?: number
          created_at?: string
          feature?: string
          id?: string
          input_tokens?: number
          metadata?: Json | null
          model?: string
          output_tokens?: number
          tenant_id?: string | null
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "ai_usage_events_agent_id_fkey"
            columns: ["agent_id"]
            isOneToOne: false
            referencedRelation: "agents"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_usage_events_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      auth_email_sends: {
        Row: {
          action_type: string
          created_at: string
          error: string | null
          id: number
          ok: boolean
          resend_email_id: string | null
          user_id: string | null
        }
        Insert: {
          action_type: string
          created_at?: string
          error?: string | null
          id?: never
          ok: boolean
          resend_email_id?: string | null
          user_id?: string | null
        }
        Update: {
          action_type?: string
          created_at?: string
          error?: string | null
          id?: never
          ok?: boolean
          resend_email_id?: string | null
          user_id?: string | null
        }
        Relationships: []
      }
      channel_page_views: {
        Row: {
          channel_id: string
          created_at: string
          edition_id: string | null
          id: string
          tenant_id: string
          traffic_source: string | null
          utm_data: Json
          visitor_fingerprint: string
        }
        Insert: {
          channel_id: string
          created_at?: string
          edition_id?: string | null
          id?: string
          tenant_id: string
          traffic_source?: string | null
          utm_data?: Json
          visitor_fingerprint: string
        }
        Update: {
          channel_id?: string
          created_at?: string
          edition_id?: string | null
          id?: string
          tenant_id?: string
          traffic_source?: string | null
          utm_data?: Json
          visitor_fingerprint?: string
        }
        Relationships: [
          {
            foreignKeyName: "channel_page_views_channel_id_fkey"
            columns: ["channel_id"]
            isOneToOne: false
            referencedRelation: "acquisition_channels"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "channel_page_views_edition_id_fkey"
            columns: ["edition_id"]
            isOneToOne: false
            referencedRelation: "newsletter_editions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "channel_page_views_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      cron_heartbeats: {
        Row: {
          consecutive_failures: number
          job: string
          last_detail: Json | null
          last_duration_ms: number | null
          last_error: string | null
          last_ok: boolean
          last_ok_at: string | null
          last_run_at: string
        }
        Insert: {
          consecutive_failures?: number
          job: string
          last_detail?: Json | null
          last_duration_ms?: number | null
          last_error?: string | null
          last_ok: boolean
          last_ok_at?: string | null
          last_run_at: string
        }
        Update: {
          consecutive_failures?: number
          job?: string
          last_detail?: Json | null
          last_duration_ms?: number | null
          last_error?: string | null
          last_ok?: boolean
          last_ok_at?: string | null
          last_run_at?: string
        }
        Relationships: []
      }
      email_broadcast_contents: {
        Row: {
          body_json: Json
          broadcast_id: string
          language: string
          subject: string
          tenant_id: string
          updated_at: string
        }
        Insert: {
          body_json: Json
          broadcast_id: string
          language: string
          subject: string
          tenant_id: string
          updated_at?: string
        }
        Update: {
          body_json?: Json
          broadcast_id?: string
          language?: string
          subject?: string
          tenant_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "email_broadcast_contents_broadcast_id_fkey"
            columns: ["broadcast_id"]
            isOneToOne: false
            referencedRelation: "email_broadcasts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "email_broadcast_contents_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      email_broadcast_recipients: {
        Row: {
          attempts: number
          broadcast_id: string
          language: string | null
          last_error: string | null
          lead_id: string
          resend_email_id: string | null
          sent_at: string | null
          skip_reason: string | null
          status: string
          tenant_id: string
        }
        Insert: {
          attempts?: number
          broadcast_id: string
          language?: string | null
          last_error?: string | null
          lead_id: string
          resend_email_id?: string | null
          sent_at?: string | null
          skip_reason?: string | null
          status?: string
          tenant_id: string
        }
        Update: {
          attempts?: number
          broadcast_id?: string
          language?: string | null
          last_error?: string | null
          lead_id?: string
          resend_email_id?: string | null
          sent_at?: string | null
          skip_reason?: string | null
          status?: string
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "email_broadcast_recipients_broadcast_id_fkey"
            columns: ["broadcast_id"]
            isOneToOne: false
            referencedRelation: "email_broadcasts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "email_broadcast_recipients_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "leads"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "email_broadcast_recipients_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "leads_list"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "email_broadcast_recipients_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      email_broadcasts: {
        Row: {
          attempts: number
          audience: Json
          cancelled_at: string | null
          cancelled_by_user_id: string | null
          confirmed_at: string | null
          confirmed_by_user_id: string | null
          created_at: string
          created_by_agent_id: string | null
          created_by_user_id: string | null
          failed_count: number
          finished_at: string | null
          guard_overridden_at: string | null
          id: string
          languages: string[]
          last_error: string | null
          name: string
          recipients_frozen_at: string | null
          scheduled_at: string | null
          scope_agent_id: string | null
          sender_agent_id: string | null
          sent_count: number
          skipped_count: number
          started_at: string | null
          status: string
          tenant_id: string
          updated_at: string
        }
        Insert: {
          attempts?: number
          audience?: Json
          cancelled_at?: string | null
          cancelled_by_user_id?: string | null
          confirmed_at?: string | null
          confirmed_by_user_id?: string | null
          created_at?: string
          created_by_agent_id?: string | null
          created_by_user_id?: string | null
          failed_count?: number
          finished_at?: string | null
          guard_overridden_at?: string | null
          id?: string
          languages?: string[]
          last_error?: string | null
          name: string
          recipients_frozen_at?: string | null
          scheduled_at?: string | null
          scope_agent_id?: string | null
          sender_agent_id?: string | null
          sent_count?: number
          skipped_count?: number
          started_at?: string | null
          status?: string
          tenant_id: string
          updated_at?: string
        }
        Update: {
          attempts?: number
          audience?: Json
          cancelled_at?: string | null
          cancelled_by_user_id?: string | null
          confirmed_at?: string | null
          confirmed_by_user_id?: string | null
          created_at?: string
          created_by_agent_id?: string | null
          created_by_user_id?: string | null
          failed_count?: number
          finished_at?: string | null
          guard_overridden_at?: string | null
          id?: string
          languages?: string[]
          last_error?: string | null
          name?: string
          recipients_frozen_at?: string | null
          scheduled_at?: string | null
          scope_agent_id?: string | null
          sender_agent_id?: string | null
          sent_count?: number
          skipped_count?: number
          started_at?: string | null
          status?: string
          tenant_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "email_broadcasts_created_by_agent_id_fkey"
            columns: ["created_by_agent_id"]
            isOneToOne: false
            referencedRelation: "agents"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "email_broadcasts_scope_agent_id_fkey"
            columns: ["scope_agent_id"]
            isOneToOne: false
            referencedRelation: "agents"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "email_broadcasts_sender_agent_id_fkey"
            columns: ["sender_agent_id"]
            isOneToOne: false
            referencedRelation: "agents"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "email_broadcasts_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      email_sends: {
        Row: {
          broadcast_id: string | null
          created_at: string
          id: string
          lead_id: string
          open_house_email_id: string | null
          resend_email_id: string
          resend_template_id: string | null
          send_type: string
          sent_at: string
          sequence_run_id: string | null
          step_order: number | null
          subject: string | null
          tenant_id: string
        }
        Insert: {
          broadcast_id?: string | null
          created_at?: string
          id?: string
          lead_id: string
          open_house_email_id?: string | null
          resend_email_id: string
          resend_template_id?: string | null
          send_type?: string
          sent_at?: string
          sequence_run_id?: string | null
          step_order?: number | null
          subject?: string | null
          tenant_id: string
        }
        Update: {
          broadcast_id?: string | null
          created_at?: string
          id?: string
          lead_id?: string
          open_house_email_id?: string | null
          resend_email_id?: string
          resend_template_id?: string | null
          send_type?: string
          sent_at?: string
          sequence_run_id?: string | null
          step_order?: number | null
          subject?: string | null
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "email_sends_broadcast_id_fkey"
            columns: ["broadcast_id"]
            isOneToOne: false
            referencedRelation: "email_broadcasts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "email_sends_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "leads"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "email_sends_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "leads_list"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "email_sends_open_house_email_id_fkey"
            columns: ["open_house_email_id"]
            isOneToOne: false
            referencedRelation: "open_house_emails"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "email_sends_sequence_run_id_fkey"
            columns: ["sequence_run_id"]
            isOneToOne: false
            referencedRelation: "lead_sequence_runs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "email_sends_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      email_sequence_steps: {
        Row: {
          active: boolean
          body_html: string | null
          body_json: Json | null
          delay_hours: number
          id: string
          resend_template_id: string | null
          sequence_id: string
          step_order: number
          subject: string | null
          tenant_id: string
        }
        Insert: {
          active?: boolean
          body_html?: string | null
          body_json?: Json | null
          delay_hours?: number
          id?: string
          resend_template_id?: string | null
          sequence_id: string
          step_order: number
          subject?: string | null
          tenant_id: string
        }
        Update: {
          active?: boolean
          body_html?: string | null
          body_json?: Json | null
          delay_hours?: number
          id?: string
          resend_template_id?: string | null
          sequence_id?: string
          step_order?: number
          subject?: string | null
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "email_sequence_steps_sequence_id_fkey"
            columns: ["sequence_id"]
            isOneToOne: false
            referencedRelation: "email_sequences"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "email_sequence_steps_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      email_sequences: {
        Row: {
          activation_type: string
          active: boolean
          agent_id: string | null
          created_at: string
          description: string | null
          id: string
          language: string
          name: string
          tenant_id: string
          trigger_tag_id: string | null
        }
        Insert: {
          activation_type?: string
          active?: boolean
          agent_id?: string | null
          created_at?: string
          description?: string | null
          id?: string
          language?: string
          name: string
          tenant_id: string
          trigger_tag_id?: string | null
        }
        Update: {
          activation_type?: string
          active?: boolean
          agent_id?: string | null
          created_at?: string
          description?: string | null
          id?: string
          language?: string
          name?: string
          tenant_id?: string
          trigger_tag_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "email_sequences_agent_id_fkey"
            columns: ["agent_id"]
            isOneToOne: false
            referencedRelation: "agents"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "email_sequences_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "email_sequences_trigger_tag_id_fkey"
            columns: ["trigger_tag_id"]
            isOneToOne: false
            referencedRelation: "lead_tags"
            referencedColumns: ["id"]
          },
        ]
      }
      folder_items: {
        Row: {
          channel_id: string | null
          created_at: string
          folder_id: string
          id: string
          owner_user_id: string
          sequence_id: string | null
        }
        Insert: {
          channel_id?: string | null
          created_at?: string
          folder_id: string
          id?: string
          owner_user_id: string
          sequence_id?: string | null
        }
        Update: {
          channel_id?: string | null
          created_at?: string
          folder_id?: string
          id?: string
          owner_user_id?: string
          sequence_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "folder_items_channel_id_fkey"
            columns: ["channel_id"]
            isOneToOne: false
            referencedRelation: "acquisition_channels"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "folder_items_folder_id_fkey"
            columns: ["folder_id"]
            isOneToOne: false
            referencedRelation: "folders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "folder_items_sequence_id_fkey"
            columns: ["sequence_id"]
            isOneToOne: false
            referencedRelation: "email_sequences"
            referencedColumns: ["id"]
          },
        ]
      }
      folders: {
        Row: {
          created_at: string
          id: string
          kind: string
          name: string
          owner_user_id: string
          position: number
          tenant_id: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          id?: string
          kind: string
          name: string
          owner_user_id: string
          position?: number
          tenant_id: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          id?: string
          kind?: string
          name?: string
          owner_user_id?: string
          position?: number
          tenant_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "folders_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      form_submissions: {
        Row: {
          answers: Json
          channel_id: string
          created_at: string
          id: string
          lead_id: string
          responded: boolean
          responded_at: string | null
          submitted_at: string
          tenant_id: string
        }
        Insert: {
          answers?: Json
          channel_id: string
          created_at?: string
          id?: string
          lead_id: string
          responded?: boolean
          responded_at?: string | null
          submitted_at?: string
          tenant_id: string
        }
        Update: {
          answers?: Json
          channel_id?: string
          created_at?: string
          id?: string
          lead_id?: string
          responded?: boolean
          responded_at?: string | null
          submitted_at?: string
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "form_submissions_channel_id_fkey"
            columns: ["channel_id"]
            isOneToOne: false
            referencedRelation: "acquisition_channels"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "form_submissions_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "leads"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "form_submissions_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "leads_list"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "form_submissions_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      invitations: {
        Row: {
          accepted_at: string | null
          agent_id: string | null
          created_at: string | null
          email: string
          expires_at: string | null
          id: string
          invited_by: string | null
          role: string
          status: string
          tenant_id: string
        }
        Insert: {
          accepted_at?: string | null
          agent_id?: string | null
          created_at?: string | null
          email: string
          expires_at?: string | null
          id?: string
          invited_by?: string | null
          role: string
          status?: string
          tenant_id: string
        }
        Update: {
          accepted_at?: string | null
          agent_id?: string | null
          created_at?: string | null
          email?: string
          expires_at?: string | null
          id?: string
          invited_by?: string | null
          role?: string
          status?: string
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "invitations_agent_id_fkey"
            columns: ["agent_id"]
            isOneToOne: false
            referencedRelation: "agents"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "invitations_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      lead_email_replies: {
        Row: {
          body_text: string | null
          created_at: string
          from_email: string
          id: string
          lead_id: string
          provider_message_id: string | null
          received_at: string
          subject: string | null
          tenant_id: string
        }
        Insert: {
          body_text?: string | null
          created_at?: string
          from_email: string
          id?: string
          lead_id: string
          provider_message_id?: string | null
          received_at: string
          subject?: string | null
          tenant_id: string
        }
        Update: {
          body_text?: string | null
          created_at?: string
          from_email?: string
          id?: string
          lead_id?: string
          provider_message_id?: string | null
          received_at?: string
          subject?: string | null
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "lead_email_replies_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "leads"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lead_email_replies_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "leads_list"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lead_email_replies_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      lead_events: {
        Row: {
          actor_user_id: string | null
          created_at: string | null
          dedup_key: string | null
          description: string
          id: string
          lead_id: string
          metadata: Json | null
          points: number | null
          tenant_id: string
          type: string
        }
        Insert: {
          actor_user_id?: string | null
          created_at?: string | null
          dedup_key?: string | null
          description: string
          id?: string
          lead_id: string
          metadata?: Json | null
          points?: number | null
          tenant_id: string
          type: string
        }
        Update: {
          actor_user_id?: string | null
          created_at?: string | null
          dedup_key?: string | null
          description?: string
          id?: string
          lead_id?: string
          metadata?: Json | null
          points?: number | null
          tenant_id?: string
          type?: string
        }
        Relationships: [
          {
            foreignKeyName: "lead_events_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "leads"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lead_events_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "leads_list"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lead_events_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      lead_score_rules: {
        Row: {
          category: string
          decays: boolean
          dimension: string
          event_type: string | null
          id: string
          is_active: boolean
          label: string | null
          match_value: string | null
          points: number
          side_effect: string | null
          tenant_id: string | null
        }
        Insert: {
          category: string
          decays?: boolean
          dimension: string
          event_type?: string | null
          id?: string
          is_active?: boolean
          label?: string | null
          match_value?: string | null
          points: number
          side_effect?: string | null
          tenant_id?: string | null
        }
        Update: {
          category?: string
          decays?: boolean
          dimension?: string
          event_type?: string | null
          id?: string
          is_active?: boolean
          label?: string | null
          match_value?: string | null
          points?: number
          side_effect?: string | null
          tenant_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "lead_score_rules_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      lead_sequence_runs: {
        Row: {
          cancelled_reason: string | null
          completed_at: string | null
          current_step_order: number
          id: string
          last_sent_at: string | null
          lead_id: string
          next_send_at: string | null
          sequence_id: string
          started_at: string
          status: string
          tenant_id: string
        }
        Insert: {
          cancelled_reason?: string | null
          completed_at?: string | null
          current_step_order?: number
          id?: string
          last_sent_at?: string | null
          lead_id: string
          next_send_at?: string | null
          sequence_id: string
          started_at?: string
          status?: string
          tenant_id: string
        }
        Update: {
          cancelled_reason?: string | null
          completed_at?: string | null
          current_step_order?: number
          id?: string
          last_sent_at?: string | null
          lead_id?: string
          next_send_at?: string | null
          sequence_id?: string
          started_at?: string
          status?: string
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "lead_sequence_runs_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "leads"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lead_sequence_runs_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "leads_list"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lead_sequence_runs_sequence_id_fkey"
            columns: ["sequence_id"]
            isOneToOne: false
            referencedRelation: "email_sequences"
            referencedColumns: ["id"]
          },
        ]
      }
      lead_status_history: {
        Row: {
          changed_at: string
          from_status: string | null
          id: string
          lead_id: string
          source: string
          tenant_id: string
          to_status: string
        }
        Insert: {
          changed_at?: string
          from_status?: string | null
          id?: string
          lead_id: string
          source?: string
          tenant_id: string
          to_status: string
        }
        Update: {
          changed_at?: string
          from_status?: string | null
          id?: string
          lead_id?: string
          source?: string
          tenant_id?: string
          to_status?: string
        }
        Relationships: [
          {
            foreignKeyName: "lead_status_history_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "leads"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lead_status_history_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "leads_list"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lead_status_history_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      lead_tag_assignments: {
        Row: {
          assigned_by: string | null
          created_at: string
          lead_id: string
          tag_id: string
          tenant_id: string
        }
        Insert: {
          assigned_by?: string | null
          created_at?: string
          lead_id: string
          tag_id: string
          tenant_id: string
        }
        Update: {
          assigned_by?: string | null
          created_at?: string
          lead_id?: string
          tag_id?: string
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "lead_tag_assignments_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "leads"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lead_tag_assignments_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "leads_list"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lead_tag_assignments_tag_id_fkey"
            columns: ["tag_id"]
            isOneToOne: false
            referencedRelation: "lead_tags"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lead_tag_assignments_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      lead_tags: {
        Row: {
          color: string
          created_at: string
          description: string | null
          id: string
          name: string
          position: number
          requires_sequence: boolean
          slug: string
          tenant_id: string
          updated_at: string
        }
        Insert: {
          color?: string
          created_at?: string
          description?: string | null
          id?: string
          name: string
          position?: number
          requires_sequence?: boolean
          slug: string
          tenant_id: string
          updated_at?: string
        }
        Update: {
          color?: string
          created_at?: string
          description?: string | null
          id?: string
          name?: string
          position?: number
          requires_sequence?: boolean
          slug?: string
          tenant_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "lead_tags_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      leads: {
        Row: {
          acquisition_channel_id: string | null
          agent_id: string
          budget_amount: number | null
          created_at: string | null
          current_score: number | null
          email: string
          email_blocked: boolean
          email_blocked_reason: string | null
          engagement_score: number | null
          first_name: string
          fit_profile: Json
          fit_score: number | null
          id: string
          language: string
          last_event_at: string | null
          last_name: string
          last_signal_at: string | null
          last_signal_type: string | null
          lender: string | null
          manual_score: number | null
          metadata: Json | null
          notes: string | null
          peak_score: number | null
          phone: string | null
          quality_score: number | null
          score_updated_at: string | null
          search_text: string | null
          stage: string
          tenant_id: string
          traffic_source: string | null
          traffic_source_detail: Json | null
          updated_at: string | null
        }
        Insert: {
          acquisition_channel_id?: string | null
          agent_id: string
          budget_amount?: number | null
          created_at?: string | null
          current_score?: number | null
          email: string
          email_blocked?: boolean
          email_blocked_reason?: string | null
          engagement_score?: number | null
          first_name: string
          fit_profile?: Json
          fit_score?: number | null
          id: string
          language: string
          last_event_at?: string | null
          last_name: string
          last_signal_at?: string | null
          last_signal_type?: string | null
          lender?: string | null
          manual_score?: number | null
          metadata?: Json | null
          notes?: string | null
          peak_score?: number | null
          phone?: string | null
          quality_score?: number | null
          score_updated_at?: string | null
          search_text?: string | null
          stage?: string
          tenant_id: string
          traffic_source?: string | null
          traffic_source_detail?: Json | null
          updated_at?: string | null
        }
        Update: {
          acquisition_channel_id?: string | null
          agent_id?: string
          budget_amount?: number | null
          created_at?: string | null
          current_score?: number | null
          email?: string
          email_blocked?: boolean
          email_blocked_reason?: string | null
          engagement_score?: number | null
          first_name?: string
          fit_profile?: Json
          fit_score?: number | null
          id?: string
          language?: string
          last_event_at?: string | null
          last_name?: string
          last_signal_at?: string | null
          last_signal_type?: string | null
          lender?: string | null
          manual_score?: number | null
          metadata?: Json | null
          notes?: string | null
          peak_score?: number | null
          phone?: string | null
          quality_score?: number | null
          score_updated_at?: string | null
          search_text?: string | null
          stage?: string
          tenant_id?: string
          traffic_source?: string | null
          traffic_source_detail?: Json | null
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "leads_acquisition_channel_id_fkey"
            columns: ["acquisition_channel_id"]
            isOneToOne: false
            referencedRelation: "acquisition_channels"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "leads_agent_id_fkey"
            columns: ["agent_id"]
            isOneToOne: false
            referencedRelation: "agents"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "leads_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      newsletter_dossiers: {
        Row: {
          created_at: string
          domains: string[]
          findings: Json
          id: string
          language: string
          period: string
          searches: number
          summary: string
          tenant_id: string
          topic: string
          topic_key: string
        }
        Insert: {
          created_at?: string
          domains?: string[]
          findings?: Json
          id?: string
          language: string
          period: string
          searches?: number
          summary: string
          tenant_id: string
          topic: string
          topic_key: string
        }
        Update: {
          created_at?: string
          domains?: string[]
          findings?: Json
          id?: string
          language?: string
          period?: string
          searches?: number
          summary?: string
          tenant_id?: string
          topic?: string
          topic_key?: string
        }
        Relationships: [
          {
            foreignKeyName: "newsletter_dossiers_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      newsletter_editions: {
        Row: {
          ai_generated: boolean
          ai_run: Json | null
          author_agent_id: string | null
          author_avatar_url: string | null
          author_name: string | null
          author_org_name: string | null
          author_title: string | null
          category: string
          channel_id: string
          content: Json
          cover_image_url: string
          cover_source: string
          created_at: string
          created_by_agent_id: string | null
          created_by_user_id: string | null
          data_as_of: string | null
          dek: string | null
          id: string
          language: string
          published_at: string | null
          slug: string
          sources: Json
          status: string
          tenant_id: string
          title: string
          translation_group_id: string | null
          unpublished_by_billing: boolean
          updated_at: string
        }
        Insert: {
          ai_generated?: boolean
          ai_run?: Json | null
          author_agent_id?: string | null
          author_avatar_url?: string | null
          author_name?: string | null
          author_org_name?: string | null
          author_title?: string | null
          category?: string
          channel_id: string
          content?: Json
          cover_image_url: string
          cover_source?: string
          created_at?: string
          created_by_agent_id?: string | null
          created_by_user_id?: string | null
          data_as_of?: string | null
          dek?: string | null
          id?: string
          language?: string
          published_at?: string | null
          slug: string
          sources?: Json
          status?: string
          tenant_id: string
          title: string
          translation_group_id?: string | null
          unpublished_by_billing?: boolean
          updated_at?: string
        }
        Update: {
          ai_generated?: boolean
          ai_run?: Json | null
          author_agent_id?: string | null
          author_avatar_url?: string | null
          author_name?: string | null
          author_org_name?: string | null
          author_title?: string | null
          category?: string
          channel_id?: string
          content?: Json
          cover_image_url?: string
          cover_source?: string
          created_at?: string
          created_by_agent_id?: string | null
          created_by_user_id?: string | null
          data_as_of?: string | null
          dek?: string | null
          id?: string
          language?: string
          published_at?: string | null
          slug?: string
          sources?: Json
          status?: string
          tenant_id?: string
          title?: string
          translation_group_id?: string | null
          unpublished_by_billing?: boolean
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "newsletter_editions_author_agent_id_fkey"
            columns: ["author_agent_id"]
            isOneToOne: false
            referencedRelation: "agents"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "newsletter_editions_channel_id_fkey"
            columns: ["channel_id"]
            isOneToOne: false
            referencedRelation: "acquisition_channels"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "newsletter_editions_created_by_agent_id_fkey"
            columns: ["created_by_agent_id"]
            isOneToOne: false
            referencedRelation: "agents"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "newsletter_editions_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      notifications: {
        Row: {
          agent_id: string | null
          created_at: string
          id: string
          lead_id: string | null
          message: string
          read: boolean
          telegram_sent: boolean
          telegram_sent_at: string | null
          tenant_id: string
          type: string
        }
        Insert: {
          agent_id?: string | null
          created_at?: string
          id?: string
          lead_id?: string | null
          message: string
          read?: boolean
          telegram_sent?: boolean
          telegram_sent_at?: string | null
          tenant_id: string
          type: string
        }
        Update: {
          agent_id?: string | null
          created_at?: string
          id?: string
          lead_id?: string | null
          message?: string
          read?: boolean
          telegram_sent?: boolean
          telegram_sent_at?: string | null
          tenant_id?: string
          type?: string
        }
        Relationships: [
          {
            foreignKeyName: "notifications_agent_id_fkey"
            columns: ["agent_id"]
            isOneToOne: false
            referencedRelation: "agents"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notifications_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "leads"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notifications_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "leads_list"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notifications_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      open_house_email_contents: {
        Row: {
          body_json: Json | null
          email_id: string
          language: string
          resend_template_id: string | null
          subject: string | null
          tenant_id: string
          updated_at: string
        }
        Insert: {
          body_json?: Json | null
          email_id: string
          language: string
          resend_template_id?: string | null
          subject?: string | null
          tenant_id: string
          updated_at?: string
        }
        Update: {
          body_json?: Json | null
          email_id?: string
          language?: string
          resend_template_id?: string | null
          subject?: string | null
          tenant_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "open_house_email_contents_email_id_fkey"
            columns: ["email_id"]
            isOneToOne: false
            referencedRelation: "open_house_emails"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "open_house_email_contents_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      open_house_email_recipients: {
        Row: {
          attempts: number
          email_id: string
          language: string | null
          last_error: string | null
          lead_id: string
          resend_email_id: string | null
          sent_at: string | null
          skip_reason: string | null
          status: string
          tenant_id: string
        }
        Insert: {
          attempts?: number
          email_id: string
          language?: string | null
          last_error?: string | null
          lead_id: string
          resend_email_id?: string | null
          sent_at?: string | null
          skip_reason?: string | null
          status?: string
          tenant_id: string
        }
        Update: {
          attempts?: number
          email_id?: string
          language?: string | null
          last_error?: string | null
          lead_id?: string
          resend_email_id?: string | null
          sent_at?: string | null
          skip_reason?: string | null
          status?: string
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "open_house_email_recipients_email_id_fkey"
            columns: ["email_id"]
            isOneToOne: false
            referencedRelation: "open_house_emails"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "open_house_email_recipients_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "leads"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "open_house_email_recipients_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "leads_list"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "open_house_email_recipients_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      open_house_emails: {
        Row: {
          attempts: number
          created_at: string
          failed_count: number
          finished_at: string | null
          id: string
          kind: string
          last_error: string | null
          open_house_id: string
          recipients_frozen_at: string | null
          revision: number
          scheduled_at: string
          sent_count: number
          skipped_count: number
          started_at: string | null
          status: string
          tenant_id: string
          updated_at: string
        }
        Insert: {
          attempts?: number
          created_at?: string
          failed_count?: number
          finished_at?: string | null
          id?: string
          kind: string
          last_error?: string | null
          open_house_id: string
          recipients_frozen_at?: string | null
          revision?: number
          scheduled_at: string
          sent_count?: number
          skipped_count?: number
          started_at?: string | null
          status?: string
          tenant_id: string
          updated_at?: string
        }
        Update: {
          attempts?: number
          created_at?: string
          failed_count?: number
          finished_at?: string | null
          id?: string
          kind?: string
          last_error?: string | null
          open_house_id?: string
          recipients_frozen_at?: string | null
          revision?: number
          scheduled_at?: string
          sent_count?: number
          skipped_count?: number
          started_at?: string | null
          status?: string
          tenant_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "open_house_emails_open_house_id_fkey"
            columns: ["open_house_id"]
            isOneToOne: false
            referencedRelation: "open_houses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "open_house_emails_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      open_house_rsvps: {
        Row: {
          attended: boolean | null
          created_at: string
          guests: number
          id: string
          lead_id: string
          open_house_id: string
          response: string
          source: string
          tenant_id: string
          updated_at: string
        }
        Insert: {
          attended?: boolean | null
          created_at?: string
          guests?: number
          id?: string
          lead_id: string
          open_house_id: string
          response: string
          source: string
          tenant_id: string
          updated_at?: string
        }
        Update: {
          attended?: boolean | null
          created_at?: string
          guests?: number
          id?: string
          lead_id?: string
          open_house_id?: string
          response?: string
          source?: string
          tenant_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "open_house_rsvps_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "leads"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "open_house_rsvps_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "leads_list"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "open_house_rsvps_open_house_id_fkey"
            columns: ["open_house_id"]
            isOneToOne: false
            referencedRelation: "open_houses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "open_house_rsvps_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      open_houses: {
        Row: {
          audience_match: string
          audience_tag_ids: string[]
          cancel_reason: string | null
          cancelled_at: string | null
          cancelled_by_user_id: string | null
          confirmed_at: string | null
          confirmed_by_user_id: string | null
          created_at: string
          created_by_agent_id: string | null
          created_by_user_id: string | null
          ends_at: string
          id: string
          languages: string[]
          property_id: string
          public_notes: string | null
          revision: number
          rsvp_enabled: boolean
          sender_agent_id: string | null
          starts_at: string
          status: string
          tenant_id: string
          timezone: string
          updated_at: string
        }
        Insert: {
          audience_match?: string
          audience_tag_ids?: string[]
          cancel_reason?: string | null
          cancelled_at?: string | null
          cancelled_by_user_id?: string | null
          confirmed_at?: string | null
          confirmed_by_user_id?: string | null
          created_at?: string
          created_by_agent_id?: string | null
          created_by_user_id?: string | null
          ends_at: string
          id?: string
          languages: string[]
          property_id: string
          public_notes?: string | null
          revision?: number
          rsvp_enabled?: boolean
          sender_agent_id?: string | null
          starts_at: string
          status?: string
          tenant_id: string
          timezone: string
          updated_at?: string
        }
        Update: {
          audience_match?: string
          audience_tag_ids?: string[]
          cancel_reason?: string | null
          cancelled_at?: string | null
          cancelled_by_user_id?: string | null
          confirmed_at?: string | null
          confirmed_by_user_id?: string | null
          created_at?: string
          created_by_agent_id?: string | null
          created_by_user_id?: string | null
          ends_at?: string
          id?: string
          languages?: string[]
          property_id?: string
          public_notes?: string | null
          revision?: number
          rsvp_enabled?: boolean
          sender_agent_id?: string | null
          starts_at?: string
          status?: string
          tenant_id?: string
          timezone?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "open_houses_created_by_agent_id_fkey"
            columns: ["created_by_agent_id"]
            isOneToOne: false
            referencedRelation: "agents"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "open_houses_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "open_houses_sender_agent_id_fkey"
            columns: ["sender_agent_id"]
            isOneToOne: false
            referencedRelation: "agents"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "open_houses_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      paddle_webhook_events: {
        Row: {
          created_at: string
          event_id: string
          event_type: string
          occurred_at: string
          payload: Json
          processed_at: string | null
          tenant_id: string | null
        }
        Insert: {
          created_at?: string
          event_id: string
          event_type: string
          occurred_at: string
          payload: Json
          processed_at?: string | null
          tenant_id?: string | null
        }
        Update: {
          created_at?: string
          event_id?: string
          event_type?: string
          occurred_at?: string
          payload?: Json
          processed_at?: string | null
          tenant_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "paddle_webhook_events_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      platform_alerts: {
        Row: {
          alert_key: string
          delivered: boolean
          id: number
          message: string
          period: string
          sent_at: string
          severity: string
        }
        Insert: {
          alert_key: string
          delivered?: boolean
          id?: never
          message: string
          period: string
          sent_at?: string
          severity: string
        }
        Update: {
          alert_key?: string
          delivered?: boolean
          id?: never
          message?: string
          period?: string
          sent_at?: string
          severity?: string
        }
        Relationships: []
      }
      platform_metrics: {
        Row: {
          account: string | null
          captured_at: string
          id: number
          limit_value: number | null
          metric: string
          provider: string
          tenant_id: string | null
          unit: string
          value: number
        }
        Insert: {
          account?: string | null
          captured_at?: string
          id?: never
          limit_value?: number | null
          metric: string
          provider: string
          tenant_id?: string | null
          unit: string
          value: number
        }
        Update: {
          account?: string | null
          captured_at?: string
          id?: never
          limit_value?: number | null
          metric?: string
          provider?: string
          tenant_id?: string | null
          unit?: string
          value?: number
        }
        Relationships: [
          {
            foreignKeyName: "platform_metrics_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      platform_requests: {
        Row: {
          category: string | null
          company: string | null
          created_at: string
          id: string
          kind: string
          message: string
          metadata: Json
          requester_email: string
          requester_name: string | null
          requester_role: string | null
          responded: boolean
          responded_at: string | null
          subject: string | null
          tenant_id: string | null
          tenant_name: string | null
        }
        Insert: {
          category?: string | null
          company?: string | null
          created_at?: string
          id?: string
          kind: string
          message: string
          metadata?: Json
          requester_email: string
          requester_name?: string | null
          requester_role?: string | null
          responded?: boolean
          responded_at?: string | null
          subject?: string | null
          tenant_id?: string | null
          tenant_name?: string | null
        }
        Update: {
          category?: string | null
          company?: string | null
          created_at?: string
          id?: string
          kind?: string
          message?: string
          metadata?: Json
          requester_email?: string
          requester_name?: string | null
          requester_role?: string | null
          responded?: boolean
          responded_at?: string | null
          subject?: string | null
          tenant_id?: string | null
          tenant_name?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "platform_requests_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      properties: {
        Row: {
          address: string
          bathrooms: number | null
          bathrooms_full: number | null
          bathrooms_half: number | null
          bedrooms: number | null
          city: string | null
          content_languages: string[]
          created_at: string
          created_by_agent_id: string | null
          created_by_user_id: string | null
          description_en: string | null
          description_es: string | null
          descriptions: Json
          detail_pdf_url: string | null
          external_url: string | null
          features_en: string[] | null
          features_es: string[] | null
          features_i18n: Json
          floor_plans: string[] | null
          gallery: string[] | null
          garage_spaces: number | null
          id: string
          image_url: string | null
          list_price: number | null
          lot_sqft: number | null
          mls_number: string | null
          name: string | null
          neighborhood: string | null
          notes: string | null
          property_type: string
          published_to_web: boolean
          slug: string | null
          sqft: number | null
          state: string | null
          status: string
          tenant_id: string
          unpublished_by_billing: boolean
          updated_at: string
          web_embeds: Json
          year_built: number | null
        }
        Insert: {
          address: string
          bathrooms?: number | null
          bathrooms_full?: number | null
          bathrooms_half?: number | null
          bedrooms?: number | null
          city?: string | null
          content_languages?: string[]
          created_at?: string
          created_by_agent_id?: string | null
          created_by_user_id?: string | null
          description_en?: string | null
          description_es?: string | null
          descriptions?: Json
          detail_pdf_url?: string | null
          external_url?: string | null
          features_en?: string[] | null
          features_es?: string[] | null
          features_i18n?: Json
          floor_plans?: string[] | null
          gallery?: string[] | null
          garage_spaces?: number | null
          id?: string
          image_url?: string | null
          list_price?: number | null
          lot_sqft?: number | null
          mls_number?: string | null
          name?: string | null
          neighborhood?: string | null
          notes?: string | null
          property_type: string
          published_to_web?: boolean
          slug?: string | null
          sqft?: number | null
          state?: string | null
          status?: string
          tenant_id: string
          unpublished_by_billing?: boolean
          updated_at?: string
          web_embeds?: Json
          year_built?: number | null
        }
        Update: {
          address?: string
          bathrooms?: number | null
          bathrooms_full?: number | null
          bathrooms_half?: number | null
          bedrooms?: number | null
          city?: string | null
          content_languages?: string[]
          created_at?: string
          created_by_agent_id?: string | null
          created_by_user_id?: string | null
          description_en?: string | null
          description_es?: string | null
          descriptions?: Json
          detail_pdf_url?: string | null
          external_url?: string | null
          features_en?: string[] | null
          features_es?: string[] | null
          features_i18n?: Json
          floor_plans?: string[] | null
          gallery?: string[] | null
          garage_spaces?: number | null
          id?: string
          image_url?: string | null
          list_price?: number | null
          lot_sqft?: number | null
          mls_number?: string | null
          name?: string | null
          neighborhood?: string | null
          notes?: string | null
          property_type?: string
          published_to_web?: boolean
          slug?: string | null
          sqft?: number | null
          state?: string | null
          status?: string
          tenant_id?: string
          unpublished_by_billing?: boolean
          updated_at?: string
          web_embeds?: Json
          year_built?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "properties_created_by_agent_id_fkey"
            columns: ["created_by_agent_id"]
            isOneToOne: false
            referencedRelation: "agents"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "properties_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      provider_settings: {
        Row: {
          balance_recorded_at: string | null
          balance_usd: number | null
          daily_quota: number | null
          domain_slots: number | null
          key: string
          key_expires_on: string | null
          label: string
          last_backup_at: string | null
          monthly_budget_usd: number | null
          monthly_cost_usd: number | null
          monthly_quota: number | null
          notes: string | null
          plan: string | null
          renews_on: string | null
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          balance_recorded_at?: string | null
          balance_usd?: number | null
          daily_quota?: number | null
          domain_slots?: number | null
          key: string
          key_expires_on?: string | null
          label: string
          last_backup_at?: string | null
          monthly_budget_usd?: number | null
          monthly_cost_usd?: number | null
          monthly_quota?: number | null
          notes?: string | null
          plan?: string | null
          renews_on?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          balance_recorded_at?: string | null
          balance_usd?: number | null
          daily_quota?: number | null
          domain_slots?: number | null
          key?: string
          key_expires_on?: string | null
          label?: string
          last_backup_at?: string | null
          monthly_budget_usd?: number | null
          monthly_cost_usd?: number | null
          monthly_quota?: number | null
          notes?: string | null
          plan?: string | null
          renews_on?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      public_rate_limits: {
        Row: {
          bucket: string
          count: number
          key: string
          window_start: string
        }
        Insert: {
          bucket: string
          count?: number
          key: string
          window_start: string
        }
        Update: {
          bucket?: string
          count?: number
          key?: string
          window_start?: string
        }
        Relationships: []
      }
      purchase_email_templates: {
        Row: {
          agent_id: string
          body_json: Json | null
          id: string
          language: string
          milestone: string
          resend_template_id: string
          subject: string | null
          tenant_id: string
          updated_at: string
        }
        Insert: {
          agent_id: string
          body_json?: Json | null
          id?: string
          language: string
          milestone: string
          resend_template_id?: string
          subject?: string | null
          tenant_id: string
          updated_at?: string
        }
        Update: {
          agent_id?: string
          body_json?: Json | null
          id?: string
          language?: string
          milestone?: string
          resend_template_id?: string
          subject?: string | null
          tenant_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "purchase_email_templates_agent_id_fkey"
            columns: ["agent_id"]
            isOneToOne: false
            referencedRelation: "agents"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "purchase_email_templates_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      purchase_processes: {
        Row: {
          address: string
          closing_date: string | null
          completed_at: string | null
          created_at: string | null
          email_completed_sent: boolean
          email_preclose_sent: boolean
          email_start_sent: boolean
          id: string
          lead_id: string
          loan_type: string
          notes: string | null
          tenant_id: string
        }
        Insert: {
          address: string
          closing_date?: string | null
          completed_at?: string | null
          created_at?: string | null
          email_completed_sent?: boolean
          email_preclose_sent?: boolean
          email_start_sent?: boolean
          id?: string
          lead_id: string
          loan_type: string
          notes?: string | null
          tenant_id: string
        }
        Update: {
          address?: string
          closing_date?: string | null
          completed_at?: string | null
          created_at?: string | null
          email_completed_sent?: boolean
          email_preclose_sent?: boolean
          email_start_sent?: boolean
          id?: string
          lead_id?: string
          loan_type?: string
          notes?: string | null
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "purchase_processes_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "leads"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "purchase_processes_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "leads_list"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "purchase_processes_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      resend_quota_state: {
        Row: {
          account: string
          daily_used: number | null
          exhausted: string | null
          exhausted_at: string | null
          headers_at: string | null
          monthly_used: number | null
          updated_at: string
        }
        Insert: {
          account: string
          daily_used?: number | null
          exhausted?: string | null
          exhausted_at?: string | null
          headers_at?: string | null
          monthly_used?: number | null
          updated_at?: string
        }
        Update: {
          account?: string
          daily_used?: number | null
          exhausted?: string | null
          exhausted_at?: string | null
          headers_at?: string | null
          monthly_used?: number | null
          updated_at?: string
        }
        Relationships: []
      }
      resend_usage_daily: {
        Row: {
          account: string
          day: string
          sent: number
        }
        Insert: {
          account: string
          day: string
          sent?: number
        }
        Update: {
          account?: string
          day?: string
          sent?: number
        }
        Relationships: []
      }
      scoring_calibrations: {
        Row: {
          actor_user_id: string | null
          changes: Json
          closes_with_fit: number
          created_at: string
          id: string
          order_after: string[]
          order_before: string[]
          source: string
          tenant_id: string
        }
        Insert: {
          actor_user_id?: string | null
          changes?: Json
          closes_with_fit?: number
          created_at?: string
          id?: string
          order_after: string[]
          order_before: string[]
          source: string
          tenant_id: string
        }
        Update: {
          actor_user_id?: string | null
          changes?: Json
          closes_with_fit?: number
          created_at?: string
          id?: string
          order_after?: string[]
          order_before?: string[]
          source?: string
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "scoring_calibrations_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      signup_requests: {
        Row: {
          billing_cycle: string | null
          business_name: string
          consumed_at: string | null
          created_at: string
          email: string
          error: string | null
          expires_at: string
          id: string
          ip_hash: string | null
          plan: string
          slug: string
          status: string
          tenant_id: string | null
          terms_accepted_at: string
          token_hash: string
        }
        Insert: {
          billing_cycle?: string | null
          business_name: string
          consumed_at?: string | null
          created_at?: string
          email: string
          error?: string | null
          expires_at: string
          id?: string
          ip_hash?: string | null
          plan: string
          slug: string
          status?: string
          tenant_id?: string | null
          terms_accepted_at: string
          token_hash: string
        }
        Update: {
          billing_cycle?: string | null
          business_name?: string
          consumed_at?: string | null
          created_at?: string
          email?: string
          error?: string | null
          expires_at?: string
          id?: string
          ip_hash?: string | null
          plan?: string
          slug?: string
          status?: string
          tenant_id?: string | null
          terms_accepted_at?: string
          token_hash?: string
        }
        Relationships: [
          {
            foreignKeyName: "signup_requests_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      storage_orphans: {
        Row: {
          bucket_id: string
          detected_at: string
          name: string
          object_created_at: string | null
          size_bytes: number
        }
        Insert: {
          bucket_id: string
          detected_at?: string
          name: string
          object_created_at?: string | null
          size_bytes?: number
        }
        Update: {
          bucket_id?: string
          detected_at?: string
          name?: string
          object_created_at?: string | null
          size_bytes?: number
        }
        Relationships: []
      }
      studio_images: {
        Row: {
          agent_id: string | null
          aspect: string
          background_path: string | null
          cost_usd: number
          created_at: string
          created_by: string | null
          error_message: string | null
          form_json: Json
          id: string
          palette: string[] | null
          property_id: string | null
          recipe: string
          reference_path: string | null
          reference_paths: string[] | null
          reference_role: string | null
          rendered_path: string | null
          scene_prompt: string | null
          source_mode: string
          status: string
          style: string
          template: string | null
          template_snapshot: Json | null
          tenant_id: string
          text_zone: string | null
          updated_at: string
        }
        Insert: {
          agent_id?: string | null
          aspect: string
          background_path?: string | null
          cost_usd?: number
          created_at?: string
          created_by?: string | null
          error_message?: string | null
          form_json: Json
          id?: string
          palette?: string[] | null
          property_id?: string | null
          recipe: string
          reference_path?: string | null
          reference_paths?: string[] | null
          reference_role?: string | null
          rendered_path?: string | null
          scene_prompt?: string | null
          source_mode?: string
          status?: string
          style: string
          template?: string | null
          template_snapshot?: Json | null
          tenant_id: string
          text_zone?: string | null
          updated_at?: string
        }
        Update: {
          agent_id?: string | null
          aspect?: string
          background_path?: string | null
          cost_usd?: number
          created_at?: string
          created_by?: string | null
          error_message?: string | null
          form_json?: Json
          id?: string
          palette?: string[] | null
          property_id?: string | null
          recipe?: string
          reference_path?: string | null
          reference_paths?: string[] | null
          reference_role?: string | null
          rendered_path?: string | null
          scene_prompt?: string | null
          source_mode?: string
          status?: string
          style?: string
          template?: string | null
          template_snapshot?: Json | null
          tenant_id?: string
          text_zone?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "studio_images_agent_id_fkey"
            columns: ["agent_id"]
            isOneToOne: false
            referencedRelation: "agents"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "studio_images_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "studio_images_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      studio_templates: {
        Row: {
          aspects: string[]
          created_at: string
          css: string
          hint: string
          html: string
          ideal_photos: number
          key: string
          label: string
          recipes: string[]
          slots: Json
          thumb_path: string | null
          updated_at: string
        }
        Insert: {
          aspects?: string[]
          created_at?: string
          css?: string
          hint?: string
          html?: string
          ideal_photos?: number
          key: string
          label: string
          recipes?: string[]
          slots?: Json
          thumb_path?: string | null
          updated_at?: string
        }
        Update: {
          aspects?: string[]
          created_at?: string
          css?: string
          hint?: string
          html?: string
          ideal_photos?: number
          key?: string
          label?: string
          recipes?: string[]
          slots?: Json
          thumb_path?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      subscriptions: {
        Row: {
          billing_cycle: string | null
          billing_exempt: boolean
          cancel_at: string | null
          created_at: string
          current_period_end: string | null
          degraded_at: string | null
          id: string
          last_event_at: string | null
          over_cap_since: string | null
          paddle_customer_id: string | null
          paddle_price_id: string | null
          paddle_subscription_id: string | null
          plan: string
          requested_plan: string | null
          started_at: string
          status: string
          tenant_id: string
          trial_ends_at: string | null
          updated_at: string
        }
        Insert: {
          billing_cycle?: string | null
          billing_exempt?: boolean
          cancel_at?: string | null
          created_at?: string
          current_period_end?: string | null
          degraded_at?: string | null
          id?: string
          last_event_at?: string | null
          over_cap_since?: string | null
          paddle_customer_id?: string | null
          paddle_price_id?: string | null
          paddle_subscription_id?: string | null
          plan?: string
          requested_plan?: string | null
          started_at?: string
          status?: string
          tenant_id: string
          trial_ends_at?: string | null
          updated_at?: string
        }
        Update: {
          billing_cycle?: string | null
          billing_exempt?: boolean
          cancel_at?: string | null
          created_at?: string
          current_period_end?: string | null
          degraded_at?: string | null
          id?: string
          last_event_at?: string | null
          over_cap_since?: string | null
          paddle_customer_id?: string | null
          paddle_price_id?: string | null
          paddle_subscription_id?: string | null
          plan?: string
          requested_plan?: string | null
          started_at?: string
          status?: string
          tenant_id?: string
          trial_ends_at?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "subscriptions_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: true
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      telegram_link_tokens: {
        Row: {
          created_at: string
          expires_at: string
          token_hash: string
          used_at: string | null
          user_id: string
        }
        Insert: {
          created_at?: string
          expires_at: string
          token_hash: string
          used_at?: string | null
          user_id: string
        }
        Update: {
          created_at?: string
          expires_at?: string
          token_hash?: string
          used_at?: string | null
          user_id?: string
        }
        Relationships: []
      }
      tenant_quality_bands: {
        Row: {
          active_leads: number
          computed_at: string
          degenerate: boolean
          p20: number
          p40: number
          p60: number
          p80: number
          tenant_id: string
        }
        Insert: {
          active_leads: number
          computed_at?: string
          degenerate?: boolean
          p20: number
          p40: number
          p60: number
          p80: number
          tenant_id: string
        }
        Update: {
          active_leads?: number
          computed_at?: string
          degenerate?: boolean
          p20?: number
          p40?: number
          p60?: number
          p80?: number
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "tenant_quality_bands_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: true
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      tenants: {
        Row: {
          ai_lead_scoring_enabled: boolean
          ai_monthly_limit_usd: number
          ai_unlimited: boolean
          budget_entry_max: number | null
          budget_premium_min: number | null
          commission_buy: number | null
          commission_model: string | null
          commission_sell: number | null
          created_at: string | null
          currency: string | null
          description: string | null
          domain_records: Json | null
          domain_status: string
          email_from_address: string | null
          id: string
          logo_url: string | null
          name: string
          newsletter_canonical_template: string | null
          newsletter_source_domains: string[] | null
          onboarding_dismissed_at: string | null
          pages_managed_by_itmano: boolean
          postal_address: string | null
          primary_areas: string[] | null
          primary_color: string
          public_site_url: string | null
          resend_account: string
          resend_domain_id: string | null
          secondary_areas: string[] | null
          sending_domain: string | null
          slug: string
          timezone: string | null
        }
        Insert: {
          ai_lead_scoring_enabled?: boolean
          ai_monthly_limit_usd?: number
          ai_unlimited?: boolean
          budget_entry_max?: number | null
          budget_premium_min?: number | null
          commission_buy?: number | null
          commission_model?: string | null
          commission_sell?: number | null
          created_at?: string | null
          currency?: string | null
          description?: string | null
          domain_records?: Json | null
          domain_status?: string
          email_from_address?: string | null
          id: string
          logo_url?: string | null
          name: string
          newsletter_canonical_template?: string | null
          newsletter_source_domains?: string[] | null
          onboarding_dismissed_at?: string | null
          pages_managed_by_itmano?: boolean
          postal_address?: string | null
          primary_areas?: string[] | null
          primary_color?: string
          public_site_url?: string | null
          resend_account?: string
          resend_domain_id?: string | null
          secondary_areas?: string[] | null
          sending_domain?: string | null
          slug: string
          timezone?: string | null
        }
        Update: {
          ai_lead_scoring_enabled?: boolean
          ai_monthly_limit_usd?: number
          ai_unlimited?: boolean
          budget_entry_max?: number | null
          budget_premium_min?: number | null
          commission_buy?: number | null
          commission_model?: string | null
          commission_sell?: number | null
          created_at?: string | null
          currency?: string | null
          description?: string | null
          domain_records?: Json | null
          domain_status?: string
          email_from_address?: string | null
          id?: string
          logo_url?: string | null
          name?: string
          newsletter_canonical_template?: string | null
          newsletter_source_domains?: string[] | null
          onboarding_dismissed_at?: string | null
          pages_managed_by_itmano?: boolean
          postal_address?: string | null
          primary_areas?: string[] | null
          primary_color?: string
          public_site_url?: string | null
          resend_account?: string
          resend_domain_id?: string | null
          secondary_areas?: string[] | null
          sending_domain?: string | null
          slug?: string
          timezone?: string | null
        }
        Relationships: []
      }
      user_profiles: {
        Row: {
          created_at: string | null
          id: string
          role: string
          telegram_chat_id: string | null
          telegram_linked_at: string | null
          telegram_muted: string[]
          telegram_scope: string
          tenant_id: string | null
        }
        Insert: {
          created_at?: string | null
          id: string
          role: string
          telegram_chat_id?: string | null
          telegram_linked_at?: string | null
          telegram_muted?: string[]
          telegram_scope?: string
          tenant_id?: string | null
        }
        Update: {
          created_at?: string | null
          id?: string
          role?: string
          telegram_chat_id?: string | null
          telegram_linked_at?: string | null
          telegram_muted?: string[]
          telegram_scope?: string
          tenant_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "user_profiles_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      leads_list: {
        Row: {
          acquisition_channel_id: string | null
          agent_id: string | null
          budget_amount: number | null
          created_at: string | null
          current_score: number | null
          email: string | null
          email_blocked: boolean | null
          email_blocked_reason: string | null
          engagement_score: number | null
          first_name: string | null
          fit_profile: Json | null
          fit_score: number | null
          id: string | null
          is_imported: boolean | null
          is_subscriber: boolean | null
          language: string | null
          last_event_at: string | null
          last_name: string | null
          last_signal_at: string | null
          last_signal_type: string | null
          lender: string | null
          manual_score: number | null
          metadata: Json | null
          notes: string | null
          peak_score: number | null
          phone: string | null
          quality_band: string | null
          quality_score: number | null
          score_updated_at: string | null
          search_text: string | null
          stage: string | null
          tag_ids: string[] | null
          tenant_id: string | null
          traffic_source: string | null
          traffic_source_detail: Json | null
          updated_at: string | null
          urgency: string | null
          urgency_rank: number | null
        }
        Relationships: [
          {
            foreignKeyName: "leads_acquisition_channel_id_fkey"
            columns: ["acquisition_channel_id"]
            isOneToOne: false
            referencedRelation: "acquisition_channels"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "leads_agent_id_fkey"
            columns: ["agent_id"]
            isOneToOne: false
            referencedRelation: "agents"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "leads_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Functions: {
      agent_api_base64url: { Args: { p_data: string }; Returns: string }
      agent_api_mint_jwt: {
        Args: { p_ttl_seconds?: number; p_user_id: string }
        Returns: string
      }
      agent_api_purge_expired: { Args: never; Returns: undefined }
      agent_api_rate_limit: {
        Args: {
          p_bucket: string
          p_limit: number
          p_token_id: string
          p_window_s?: number
        }
        Returns: {
          allowed: boolean
          remaining: number
          reset_at: string
        }[]
      }
      ai_daily_spend: {
        Args: { p_days: number; p_provider: string }
        Returns: {
          cost_usd: number
          day: string
        }[]
      }
      ai_provider_of: { Args: { model: string }; Returns: string }
      ai_spend_since: {
        Args: { p_provider: string; p_since: string }
        Returns: number
      }
      ai_usage_summary: {
        Args: { p_agent_id: string; p_months?: number; p_tenant_id: string }
        Returns: Json
      }
      auth_discard_unprofiled_user: {
        Args: { p_email: string }
        Returns: boolean
      }
      auth_email_has_profile: { Args: { p_email: string }; Returns: boolean }
      auth_user_id_by_email: { Args: { p_email: string }; Returns: string }
      channel_asks_fit_questions: {
        Args: { p_channel_type: string; p_explicit: boolean }
        Returns: boolean
      }
      channel_leads_trend: {
        Args: { p_days: number; p_tenant_id: string; p_time_zone: string }
        Returns: Json
      }
      channel_metrics: {
        Args: { p_channel_ids: string[]; p_window_days?: number }
        Returns: Json
      }
      decay_lead_scores: {
        Args: { p_dry_run?: boolean }
        Returns: {
          affected_lead_id: string
          lead_tenant_id: string
          new_score: number
          new_stage: string
          old_score: number
          old_stage: string
          stage_changed: boolean
        }[]
      }
      email_broadcast_metrics: {
        Args: { p_broadcast_ids: string[]; p_tenant_id: string }
        Returns: Json
      }
      email_dashboard_stats: {
        Args: {
          p_agent_id: string
          p_days: number
          p_tenant_id: string
          p_time_zone: string
        }
        Returns: Json
      }
      ensure_tag_email_sequences: {
        Args: { p_tenant_id: string }
        Returns: number
      }
      find_storage_orphans: {
        Args: { min_age: string }
        Returns: {
          bucket_id: string
          created_at: string
          name: string
          size_bytes: number
        }[]
      }
      get_my_tenant_id: { Args: never; Returns: string }
      import_all_tag_sequence_steps: {
        Args: { p_sequences: Json; p_tenant_id: string }
        Returns: Json
      }
      import_tag_sequence_steps: {
        Args: { p_sequence_id: string; p_steps: Json; p_tenant_id: string }
        Returns: Json
      }
      is_storage_object_referenced: {
        Args: { p_bucket: string; p_name: string }
        Returns: boolean
      }
      is_super_admin: { Args: never; Returns: boolean }
      lead_analytics_stats: {
        Args: { p_agent_id?: string; p_months?: number; p_tenant_id?: string }
        Returns: Json
      }
      lead_dashboard_stats: {
        Args: { p_agent_id?: string; p_tenant_id?: string }
        Returns: Json
      }
      lead_response_time_stats: {
        Args: {
          p_action_types?: string[]
          p_agent_id?: string
          p_days?: number
          p_include_manual_rules?: boolean
          p_tenant_id?: string
        }
        Returns: Json
      }
      lead_score_histogram: {
        Args: { p_agent_id: string; p_tenant_id: string }
        Returns: number[]
      }
      newsletter_growth: {
        Args: { p_months: number; p_tenant_id: string }
        Returns: Json
      }
      platform_totals: { Args: never; Returns: Json }
      platform_usage: {
        Args: never
        Returns: {
          agents: number
          ai_usd_month: number
          emails_month: number
          emails_today: number
          leads: number
          logins: number
          storage_bytes: number
          tenant_id: string
          web_properties: number
        }[]
      }
      preview_score_rule_changes: {
        Args: { p_changes: Json }
        Returns: {
          active_leads: number
          alta_after: number
          alta_before: number
          band_changed: number
          degenerate_after: boolean
          degenerate_before: boolean
          score_changed: number
          tenant_id: string
          tenant_name: string
        }[]
      }
      provision_tenant: {
        Args: {
          p_ai_budget: number
          p_color: string
          p_id: string
          p_name: string
          p_owner_user_id?: string
          p_plan: string
          p_signup_request_id?: string
          p_slug: string
          p_trial: boolean
        }
        Returns: string
      }
      public_rate_limit: {
        Args: {
          p_bucket: string
          p_key: string
          p_limit: number
          p_window_s?: number
        }
        Returns: {
          allowed: boolean
          remaining: number
          reset_at: string
        }[]
      }
      quality_band_for: {
        Args: {
          p_fixed: boolean
          p_p20: number
          p_p40: number
          p_p60: number
          p_p80: number
          p_q: number
        }
        Returns: string
      }
      recalc_lead_score: { Args: { p_lead_id: string }; Returns: undefined }
      recompute_lead_score: { Args: { p_lead_id: string }; Returns: undefined }
      recompute_scores_bulk: { Args: { p_tenant_id?: string }; Returns: number }
      record_heartbeat: {
        Args: {
          p_detail?: Json
          p_duration_ms?: number
          p_error?: string
          p_job: string
          p_ok: boolean
        }
        Returns: undefined
      }
      record_resend_send: {
        Args: {
          p_account: string
          p_daily_used?: number
          p_exhausted?: string
          p_monthly_used?: number
          p_sent: number
        }
        Returns: undefined
      }
      refresh_quality_bands: { Args: never; Returns: number }
      refresh_storage_orphans: {
        Args: never
        Returns: {
          bytes: number
          orphans: number
        }[]
      }
      resend_quota_status: { Args: { p_account: string }; Returns: Json }
      rls_jwt_base64url_encode: { Args: { data: string }; Returns: string }
      rls_jwt_sign: { Args: { payload: Json; secret: string }; Returns: string }
      rls_test_create_user: {
        Args: { p_email: string; p_password: string }
        Returns: string
      }
      rls_test_delete_user: { Args: { p_email: string }; Returns: undefined }
      rls_test_get_user_id: { Args: { p_email: string }; Returns: string }
      rls_test_mint_jwt:
        | { Args: { p_email: string }; Returns: string }
        | { Args: { p_email: string; p_secret: string }; Returns: string }
      schema_snapshot: { Args: never; Returns: Json }
      scoring_health: { Args: { p_tenant_id: string }; Returns: Json }
      scoring_quality_preview: {
        Args: { p_changes: Json }
        Returns: {
          lead_id: string
          q: number
          tenant_id: string
        }[]
      }
      scoring_rule_usage: {
        Args: { p_days?: number; p_tenant_id?: string }
        Returns: {
          category: string
          dimension: string
          hits: number
          leads: number
          match_value: string
        }[]
      }
      seed_default_lead_tags: {
        Args: { p_tenant_id: string }
        Returns: undefined
      }
      sequence_eligible_leads: {
        Args: {
          p_agent_filter?: string
          p_agent_id?: string
          p_language?: string
          p_limit?: number
          p_search?: string
          p_sequence_id: string
          p_stage?: string
          p_tenant_id?: string
        }
        Returns: Json
      }
      sequence_email_metrics: {
        Args: { p_sequence_ids?: string[]; p_tenant_id?: string }
        Returns: Json
      }
      storage_objects_still_orphaned: {
        Args: { min_age: string; p_bucket: string; p_names: string[] }
        Returns: string[]
      }
      storage_reference_texts: { Args: never; Returns: string[] }
      table_grants_snapshot: { Args: never; Returns: Json }
      tenant_channel_metrics: {
        Args: { p_tenant_id: string; p_window_days?: number }
        Returns: Json
      }
      tenant_hub_stats: { Args: { p_days?: number }; Returns: Json }
      tenant_owner_emails: {
        Args: never
        Returns: {
          email: string
          tenant_id: string
        }[]
      }
      tenant_storage_usage: {
        Args: { p_tenant_id: string }
        Returns: {
          bucket_id: string
          bytes: number
          objects: number
        }[]
      }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {},
  },
} as const
