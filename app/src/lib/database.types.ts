
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {
  
  "public": {
          Tables: {
            "ai_usage": {
                  Row: {
                    "cache_read_tokens": number,"cache_write_1h_tokens": number,"cache_write_5m_tokens": number,"created_at": string,"failed": boolean,"had_image": boolean,"household_id": string,"id": number,"input_tokens": number,"kind": string,"member_id": string | null,"model": string,"output_tokens": number,"steps": number
                  }
                  ComputedFields: never
                  Insert: {
                    "cache_read_tokens"?: number,"cache_write_1h_tokens"?: number,"cache_write_5m_tokens"?: number,"created_at"?: string,"failed"?: boolean,"had_image"?: boolean,"household_id": string,"id"?: never,"input_tokens"?: number,"kind": string,"member_id"?: string | null,"model": string,"output_tokens"?: number,"steps"?: number
                  }
                  Update: {
                    "cache_read_tokens"?: number,"cache_write_1h_tokens"?: number,"cache_write_5m_tokens"?: number,"created_at"?: string,"failed"?: boolean,"had_image"?: boolean,"household_id"?: string,"id"?: never,"input_tokens"?: number,"kind"?: string,"member_id"?: string | null,"model"?: string,"output_tokens"?: number,"steps"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "ai_usage_household_id_fkey"
      columns: ["household_id"]
isOneToOne: false
      referencedRelation: "households"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "ai_usage_member_id_fkey"
      columns: ["member_id"]
isOneToOne: false
      referencedRelation: "family_members"
      referencedColumns: ["id"]
    }
                  ]
                },"calendar_links": {
                  Row: {
                    "calendar_event_id": string,"event_id": string,"household_id": string,"occurrence_date": string,"signature": string,"starts_at": string,"target": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "calendar_event_id": string,"event_id": string,"household_id": string,"occurrence_date": string,"signature": string,"starts_at": string,"target": string,"updated_at"?: string
                  }
                  Update: {
                    "calendar_event_id"?: string,"event_id"?: string,"household_id"?: string,"occurrence_date"?: string,"signature"?: string,"starts_at"?: string,"target"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "calendar_links_household_id_fkey"
      columns: ["household_id"]
isOneToOne: false
      referencedRelation: "households"
      referencedColumns: ["id"]
    }
                  ]
                },"conversations": {
                  Row: {
                    "created_at": string,"household_id": string,"id": string,"kind": string,"member_id": string,"title": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"household_id": string,"id"?: string,"kind"?: string,"member_id": string,"title"?: string,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"household_id"?: string,"id"?: string,"kind"?: string,"member_id"?: string,"title"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "conversations_household_id_fkey"
      columns: ["household_id"]
isOneToOne: false
      referencedRelation: "households"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "conversations_member_id_fkey"
      columns: ["member_id"]
isOneToOne: false
      referencedRelation: "family_members"
      referencedColumns: ["id"]
    }
                  ]
                },"event_members": {
                  Row: {
                    "event_id": string,"member_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "event_id": string,"member_id": string
                  }
                  Update: {
                    "event_id"?: string,"member_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "event_members_event_id_fkey"
      columns: ["event_id"]
isOneToOne: false
      referencedRelation: "events"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "event_members_member_id_fkey"
      columns: ["member_id"]
isOneToOne: false
      referencedRelation: "family_members"
      referencedColumns: ["id"]
    }
                  ]
                },"event_overrides": {
                  Row: {
                    "cancelled": boolean,"ends_at": string | null,"event_id": string,"location_label": string | null,"occurrence_date": string,"starts_at": string | null,"title": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "cancelled"?: boolean,"ends_at"?: string | null,"event_id": string,"location_label"?: string | null,"occurrence_date": string,"starts_at"?: string | null,"title"?: string | null
                  }
                  Update: {
                    "cancelled"?: boolean,"ends_at"?: string | null,"event_id"?: string,"location_label"?: string | null,"occurrence_date"?: string,"starts_at"?: string | null,"title"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "event_overrides_event_id_fkey"
      columns: ["event_id"]
isOneToOne: false
      referencedRelation: "events"
      referencedColumns: ["id"]
    }
                  ]
                },"events": {
                  Row: {
                    "all_day": boolean,"created_at": string,"created_by": string | null,"ends_at": string | null,"household_id": string,"id": string,"important": boolean,"location_label": string | null,"remind_minutes_before": number | null,"repeat_days": (number)[] | null,"repeat_every_weeks": number,"repeat_month_day": number | null,"repeat_until": string | null,"starts_at": string,"status": Database["public"]['Enums']["event_status"],"title": string,"type": Database["public"]['Enums']["event_type"],"updated_at": string,"visibility": Database["public"]['Enums']["event_visibility"]
                  }
                  ComputedFields: never
                  Insert: {
                    "all_day"?: boolean,"created_at"?: string,"created_by"?: string | null,"ends_at"?: string | null,"household_id": string,"id"?: string,"important"?: boolean,"location_label"?: string | null,"remind_minutes_before"?: number | null,"repeat_days"?: (number)[] | null,"repeat_every_weeks"?: number,"repeat_month_day"?: number | null,"repeat_until"?: string | null,"starts_at": string,"status"?: Database["public"]['Enums']["event_status"],"title": string,"type"?: Database["public"]['Enums']["event_type"],"updated_at"?: string,"visibility"?: Database["public"]['Enums']["event_visibility"]
                  }
                  Update: {
                    "all_day"?: boolean,"created_at"?: string,"created_by"?: string | null,"ends_at"?: string | null,"household_id"?: string,"id"?: string,"important"?: boolean,"location_label"?: string | null,"remind_minutes_before"?: number | null,"repeat_days"?: (number)[] | null,"repeat_every_weeks"?: number,"repeat_month_day"?: number | null,"repeat_until"?: string | null,"starts_at"?: string,"status"?: Database["public"]['Enums']["event_status"],"title"?: string,"type"?: Database["public"]['Enums']["event_type"],"updated_at"?: string,"visibility"?: Database["public"]['Enums']["event_visibility"]
                  }
                  Relationships: [
                    {
      foreignKeyName: "events_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "family_members"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "events_household_id_fkey"
      columns: ["household_id"]
isOneToOne: false
      referencedRelation: "households"
      referencedColumns: ["id"]
    }
                  ]
                },"family_members": {
                  Row: {
                    "auth_user_id": string | null,"calendar_id": string | null,"calendar_name": string | null,"color": string | null,"created_at": string,"household_id": string,"id": string,"invite_code": string | null,"invite_expires_at": string | null,"kid_code": string,"nickname": string,"push_token": string | null,"role": Database["public"]['Enums']["member_role"],"timezone": string | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "auth_user_id"?: string | null,"calendar_id"?: string | null,"calendar_name"?: string | null,"color"?: string | null,"created_at"?: string,"household_id": string,"id"?: string,"invite_code"?: string | null,"invite_expires_at"?: string | null,"kid_code"?: string,"nickname": string,"push_token"?: string | null,"role": Database["public"]['Enums']["member_role"],"timezone"?: string | null,"updated_at"?: string
                  }
                  Update: {
                    "auth_user_id"?: string | null,"calendar_id"?: string | null,"calendar_name"?: string | null,"color"?: string | null,"created_at"?: string,"household_id"?: string,"id"?: string,"invite_code"?: string | null,"invite_expires_at"?: string | null,"kid_code"?: string,"nickname"?: string,"push_token"?: string | null,"role"?: Database["public"]['Enums']["member_role"],"timezone"?: string | null,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "family_members_household_id_fkey"
      columns: ["household_id"]
isOneToOne: false
      referencedRelation: "households"
      referencedColumns: ["id"]
    }
                  ]
                },"homework": {
                  Row: {
                    "created_at": string,"created_by": string | null,"description": string | null,"due_date": string,"household_id": string,"id": string,"member_id": string,"planned_minutes": number | null,"planned_start": string | null,"status": Database["public"]['Enums']["homework_status"],"subject": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"description"?: string | null,"due_date": string,"household_id": string,"id"?: string,"member_id": string,"planned_minutes"?: number | null,"planned_start"?: string | null,"status"?: Database["public"]['Enums']["homework_status"],"subject": string,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"description"?: string | null,"due_date"?: string,"household_id"?: string,"id"?: string,"member_id"?: string,"planned_minutes"?: number | null,"planned_start"?: string | null,"status"?: Database["public"]['Enums']["homework_status"],"subject"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "homework_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "family_members"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "homework_household_id_fkey"
      columns: ["household_id"]
isOneToOne: false
      referencedRelation: "households"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "homework_member_id_fkey"
      columns: ["member_id"]
isOneToOne: false
      referencedRelation: "family_members"
      referencedColumns: ["id"]
    }
                  ]
                },"households": {
                  Row: {
                    "briefing_time": string,"calendar_sync_device": string | null,"calendar_sync_member_id": string | null,"calendar_synced_at": string | null,"checkin_time": string,"created_at": string,"evening_time": string,"id": string,"name": string,"parent_calendar_id": string | null,"parent_calendar_title": string | null,"timezone": string
                  }
                  ComputedFields: never
                  Insert: {
                    "briefing_time"?: string,"calendar_sync_device"?: string | null,"calendar_sync_member_id"?: string | null,"calendar_synced_at"?: string | null,"checkin_time"?: string,"created_at"?: string,"evening_time"?: string,"id"?: string,"name": string,"parent_calendar_id"?: string | null,"parent_calendar_title"?: string | null,"timezone"?: string
                  }
                  Update: {
                    "briefing_time"?: string,"calendar_sync_device"?: string | null,"calendar_sync_member_id"?: string | null,"calendar_synced_at"?: string | null,"checkin_time"?: string,"created_at"?: string,"evening_time"?: string,"id"?: string,"name"?: string,"parent_calendar_id"?: string | null,"parent_calendar_title"?: string | null,"timezone"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "households_calendar_sync_member_id_fkey"
      columns: ["calendar_sync_member_id"]
isOneToOne: false
      referencedRelation: "family_members"
      referencedColumns: ["id"]
    }
                  ]
                },"kid_requests": {
                  Row: {
                    "created_at": string,"decided_at": string | null,"decided_by": string | null,"expires_at": string,"household_id": string,"id": string,"member_id": string,"secret_hash": string,"status": Database["public"]['Enums']["kid_request_status"]
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"decided_at"?: string | null,"decided_by"?: string | null,"expires_at"?: string,"household_id": string,"id"?: string,"member_id": string,"secret_hash": string,"status"?: Database["public"]['Enums']["kid_request_status"]
                  }
                  Update: {
                    "created_at"?: string,"decided_at"?: string | null,"decided_by"?: string | null,"expires_at"?: string,"household_id"?: string,"id"?: string,"member_id"?: string,"secret_hash"?: string,"status"?: Database["public"]['Enums']["kid_request_status"]
                  }
                  Relationships: [
                    {
      foreignKeyName: "kid_requests_decided_by_fkey"
      columns: ["decided_by"]
isOneToOne: false
      referencedRelation: "family_members"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "kid_requests_household_id_fkey"
      columns: ["household_id"]
isOneToOne: false
      referencedRelation: "households"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "kid_requests_member_id_fkey"
      columns: ["member_id"]
isOneToOne: false
      referencedRelation: "family_members"
      referencedColumns: ["id"]
    }
                  ]
                },"meals": {
                  Row: {
                    "date": string,"dish": string,"household_id": string,"id": string,"meal_type": Database["public"]['Enums']["meal_type"],"notes": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "date": string,"dish": string,"household_id": string,"id"?: string,"meal_type"?: Database["public"]['Enums']["meal_type"],"notes"?: string | null
                  }
                  Update: {
                    "date"?: string,"dish"?: string,"household_id"?: string,"id"?: string,"meal_type"?: Database["public"]['Enums']["meal_type"],"notes"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "meals_household_id_fkey"
      columns: ["household_id"]
isOneToOne: false
      referencedRelation: "households"
      referencedColumns: ["id"]
    }
                  ]
                },"messages": {
                  Row: {
                    "content": NonNullable<Json>,"conversation_id": string | null,"created_at": string,"household_id": string,"id": string,"member_id": string,"role": Database["public"]['Enums']["message_role"]
                  }
                  ComputedFields: never
                  Insert: {
                    "content": NonNullable<Json>,"conversation_id"?: string | null,"created_at"?: string,"household_id": string,"id"?: string,"member_id": string,"role": Database["public"]['Enums']["message_role"]
                  }
                  Update: {
                    "content"?: NonNullable<Json>,"conversation_id"?: string | null,"created_at"?: string,"household_id"?: string,"id"?: string,"member_id"?: string,"role"?: Database["public"]['Enums']["message_role"]
                  }
                  Relationships: [
                    {
      foreignKeyName: "messages_conversation_id_fkey"
      columns: ["conversation_id"]
isOneToOne: false
      referencedRelation: "conversations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "messages_household_id_fkey"
      columns: ["household_id"]
isOneToOne: false
      referencedRelation: "households"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "messages_member_id_fkey"
      columns: ["member_id"]
isOneToOne: false
      referencedRelation: "family_members"
      referencedColumns: ["id"]
    }
                  ]
                },"notification_log": {
                  Row: {
                    "body": string,"created_at": string,"delivered": boolean | null,"error": string | null,"household_id": string,"id": number,"kind": string,"member_id": string,"ref": string,"title": string
                  }
                  ComputedFields: never
                  Insert: {
                    "body": string,"created_at"?: string,"delivered"?: boolean | null,"error"?: string | null,"household_id": string,"id"?: never,"kind": string,"member_id": string,"ref": string,"title": string
                  }
                  Update: {
                    "body"?: string,"created_at"?: string,"delivered"?: boolean | null,"error"?: string | null,"household_id"?: string,"id"?: never,"kind"?: string,"member_id"?: string,"ref"?: string,"title"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "notification_log_household_id_fkey"
      columns: ["household_id"]
isOneToOne: false
      referencedRelation: "households"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "notification_log_member_id_fkey"
      columns: ["member_id"]
isOneToOne: false
      referencedRelation: "family_members"
      referencedColumns: ["id"]
    }
                  ]
                },"pending_actions": {
                  Row: {
                    "created_at": string,"error": string | null,"household_id": string,"id": string,"kind": string,"member_id": string,"message_id": string | null,"payload": NonNullable<Json>,"resolved_at": string | null,"status": Database["public"]['Enums']["action_status"],"summary": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"error"?: string | null,"household_id": string,"id"?: string,"kind": string,"member_id": string,"message_id"?: string | null,"payload": NonNullable<Json>,"resolved_at"?: string | null,"status"?: Database["public"]['Enums']["action_status"],"summary": string
                  }
                  Update: {
                    "created_at"?: string,"error"?: string | null,"household_id"?: string,"id"?: string,"kind"?: string,"member_id"?: string,"message_id"?: string | null,"payload"?: NonNullable<Json>,"resolved_at"?: string | null,"status"?: Database["public"]['Enums']["action_status"],"summary"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "pending_actions_household_id_fkey"
      columns: ["household_id"]
isOneToOne: false
      referencedRelation: "households"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "pending_actions_member_id_fkey"
      columns: ["member_id"]
isOneToOne: false
      referencedRelation: "family_members"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "pending_actions_message_id_fkey"
      columns: ["message_id"]
isOneToOne: false
      referencedRelation: "messages"
      referencedColumns: ["id"]
    }
                  ]
                },"tasks": {
                  Row: {
                    "approved": boolean,"category": string | null,"created_at": string,"created_by": string | null,"due_at": string | null,"household_id": string,"id": string,"owner_id": string | null,"planned_minutes": number | null,"planned_start": string | null,"status": Database["public"]['Enums']["task_status"],"title": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "approved"?: boolean,"category"?: string | null,"created_at"?: string,"created_by"?: string | null,"due_at"?: string | null,"household_id": string,"id"?: string,"owner_id"?: string | null,"planned_minutes"?: number | null,"planned_start"?: string | null,"status"?: Database["public"]['Enums']["task_status"],"title": string,"updated_at"?: string
                  }
                  Update: {
                    "approved"?: boolean,"category"?: string | null,"created_at"?: string,"created_by"?: string | null,"due_at"?: string | null,"household_id"?: string,"id"?: string,"owner_id"?: string | null,"planned_minutes"?: number | null,"planned_start"?: string | null,"status"?: Database["public"]['Enums']["task_status"],"title"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "tasks_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "family_members"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "tasks_household_id_fkey"
      columns: ["household_id"]
isOneToOne: false
      referencedRelation: "households"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "tasks_owner_id_fkey"
      columns: ["owner_id"]
isOneToOne: false
      referencedRelation: "family_members"
      referencedColumns: ["id"]
    }
                  ]
                },"tool_calls": {
                  Row: {
                    "created_at": string,"error": string | null,"household_id": string,"id": number,"input": NonNullable<Json>,"member_id": string | null,"ok": boolean,"tool": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"error"?: string | null,"household_id": string,"id"?: never,"input": NonNullable<Json>,"member_id"?: string | null,"ok": boolean,"tool": string
                  }
                  Update: {
                    "created_at"?: string,"error"?: string | null,"household_id"?: string,"id"?: never,"input"?: NonNullable<Json>,"member_id"?: string | null,"ok"?: boolean,"tool"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "tool_calls_household_id_fkey"
      columns: ["household_id"]
isOneToOne: false
      referencedRelation: "households"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "tool_calls_member_id_fkey"
      columns: ["member_id"]
isOneToOne: false
      referencedRelation: "family_members"
      referencedColumns: ["id"]
    }
                  ]
                }
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            "cancel_invite":
{ Args: { "p_member": string }; Returns: undefined
                           },
"claim_invite":
{ Args: { "p_code": string }; Returns: string
                           },
"create_household":
{ Args: { "p_name": string,"p_nickname": string,"p_timezone"?: string }; Returns: string
                           },
"decide_kid_request":
{ Args: { "p_approve": boolean,"p_request": string }; Returns: undefined
                           },
"event_occurrences":
{ Args: { "p_from": string,"p_to": string }; Returns: {
              "all_day": boolean,"changed": boolean,"ends_at": string,"event_id": string,"important": boolean,"location_label": string,"occurrence_date": string,"recurring": boolean,"remind_minutes_before": number,"starts_at": string,"status": Database["public"]['Enums']["event_status"],"title": string,"type": Database["public"]['Enums']["event_type"],"visibility": Database["public"]['Enums']["event_visibility"]
            }[]
                           },
"family_pin_is_set":
{ Args: Record<PropertyKey, never>; Returns: boolean
                           },
"household_occurrences":
{ Args: { "p_from": string,"p_household": string,"p_to": string }; Returns: {
              "all_day": boolean,"changed": boolean,"ends_at": string,"event_id": string,"important": boolean,"location_label": string,"occurrence_date": string,"recurring": boolean,"remind_minutes_before": number,"starts_at": string,"status": Database["public"]['Enums']["event_status"],"title": string,"type": Database["public"]['Enums']["event_type"],"visibility": Database["public"]['Enums']["event_visibility"]
            }[]
                           },
"invite_member":
{ Args: { "p_nickname": string,"p_role": Database["public"]['Enums']["member_role"] }; Returns: string
                           },
"kid_link_user":
{ Args: { "p_member": string,"p_user": string }; Returns: boolean
                           },
"kid_request":
{ Args: { "p_kid_code": string,"p_pin": string,"p_secret_hash": string }; Returns: Json
                           },
"kid_request_status":
{ Args: { "p_request": string,"p_secret_hash": string }; Returns: Json
                           },
"new_kid_code":
{ Args: { "p_member": string }; Returns: string
                           },
"propose_event":
{ Args: { "p_ends_at"?: string,"p_location_label"?: string,"p_starts_at": string,"p_title": string,"p_type": Database["public"]['Enums']["event_type"] }; Returns: string
                           },
"register_push_token":
{ Args: { "p_token": string }; Returns: undefined
                           },
"renew_invite":
{ Args: { "p_member": string }; Returns: string
                           },
"set_family_pin":
{ Args: { "p_pin": string }; Returns: undefined
                           },
"set_household_timezone":
{ Args: { "p_timezone": string }; Returns: undefined
                           },
"set_my_timezone":
{ Args: { "p_timezone": string }; Returns: undefined
                           }
          }
          Enums: {
            "action_status": "pending"|"confirmed"|"cancelled"|"failed","event_status": "pending"|"approved"|"rejected","event_type": "school"|"sport"|"appointment"|"social"|"other","event_visibility": "parent_only"|"child","homework_status": "todo"|"in_progress"|"done","kid_request_status": "pending"|"approved"|"denied"|"used","meal_type": "breakfast"|"lunch"|"dinner"|"snack","member_role": "parent"|"child"|"helper","message_role": "user"|"assistant","task_status": "open"|"done"
          }
          CompositeTypes: {
            [_ in never]: never
          }
        }
}

type DatabaseWithoutInternals = Omit<Database, '__InternalSupabase'>

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
  ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
      Row: infer R
    }
    ? R
    : never
  : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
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
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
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
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
  ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
  : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
  ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
  : never

export const Constants = {
  "public": {
          Enums: {
            "action_status": ["pending", "confirmed", "cancelled", "failed"],"event_status": ["pending", "approved", "rejected"],"event_type": ["school", "sport", "appointment", "social", "other"],"event_visibility": ["parent_only", "child"],"homework_status": ["todo", "in_progress", "done"],"kid_request_status": ["pending", "approved", "denied", "used"],"meal_type": ["breakfast", "lunch", "dinner", "snack"],"member_role": ["parent", "child", "helper"],"message_role": ["user", "assistant"],"task_status": ["open", "done"]
          }
        }
} as const
