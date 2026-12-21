export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export type UserRole = "admin" | "manager" | "employee" | "guest";
export type TaskStatus = "pending" | "in_progress" | "in_review" | "completed";
export type TaskPriority = "low" | "medium" | "high" | "urgent";
export type IssueType = "epic" | "story" | "task" | "bug" | "subtask";
export type SprintState = "planned" | "active" | "completed";
export type WorkflowCategory = "todo" | "in_progress" | "done";
export type TaskLinkType = "blocks" | "relates_to" | "duplicates";
export type ProjectViewType = "board" | "list" | "calendar" | "timeline";
export type CustomFieldType =
  | "text"
  | "long_text"
  | "number"
  | "currency"
  | "date"
  | "dropdown"
  | "multi_select"
  | "checkbox"
  | "user"
  | "url"
  | "formula";

export interface Database {
  public: {
    Tables: {
      organizations: {
        Row: {
          id: string;
          name: string;
          logo_url: string | null;
          timezone: string;
          slack_webhook_url?: string | null;
          slack_notifications_enabled?: boolean | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          name: string;
          logo_url?: string | null;
          timezone?: string;
          slack_webhook_url?: string | null;
          slack_notifications_enabled?: boolean | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          name?: string;
          logo_url?: string | null;
          timezone?: string;
          slack_webhook_url?: string | null;
          slack_notifications_enabled?: boolean | null;
          created_at?: string;
        };
      };
      profiles: {
        Row: {
          id: string;
          org_id: string | null;
          full_name: string | null;
          role: UserRole;
          avatar_url: string | null;
          notification_preferences?: Json | null;
          created_at: string;
        };
        Insert: {
          id: string;
          org_id?: string | null;
          full_name?: string | null;
          role?: UserRole;
          avatar_url?: string | null;
          notification_preferences?: Json | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          org_id?: string | null;
          full_name?: string | null;
          role?: UserRole;
          avatar_url?: string | null;
          notification_preferences?: Json | null;
          created_at?: string;
        };
      };
      teams: {
        Row: {
          id: string;
          org_id: string;
          name: string;
          manager_id: string | null;
        };
        Insert: {
          id?: string;
          org_id: string;
          name: string;
          manager_id?: string | null;
        };
        Update: {
          id?: string;
          org_id?: string;
          name?: string;
          manager_id?: string | null;
        };
      };
      team_members: {
        Row: {
          team_id: string;
          user_id: string;
        };
        Insert: {
          team_id: string;
          user_id: string;
        };
        Update: {
          team_id?: string;
          user_id?: string;
        };
      };
      tasks: {
        Row: {
          id: string;
          org_id: string;
          team_id: string | null;
          title: string;
          description: string | null;
          status: TaskStatus;
          priority: TaskPriority;
          due_date: string | null;
          created_by: string | null;
          created_at: string;
          updated_at: string;
          deleted_at?: string | null;
          project_id?: string | null;
          sprint_id?: string | null;
          parent_task_id?: string | null;
          issue_key?: string | null;
          issue_type?: IssueType | null;
          workflow_status_id?: string | null;
          story_points?: number | null;
          original_estimate_minutes?: number | null;
          remaining_estimate_minutes?: number | null;
          time_spent_minutes?: number;
          backlog_rank?: number;
          start_date?: string | null;
          completed_at?: string | null;
          component_id?: string | null;
          release_id?: string | null;
          template_id?: string | null;
        };
        Insert: {
          id?: string;
          org_id: string;
          team_id?: string | null;
          title: string;
          description?: string | null;
          status?: TaskStatus;
          priority?: TaskPriority;
          due_date?: string | null;
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
          deleted_at?: string | null;
          project_id?: string | null;
          sprint_id?: string | null;
          parent_task_id?: string | null;
          issue_key?: string | null;
          issue_type?: IssueType | null;
          workflow_status_id?: string | null;
          story_points?: number | null;
          original_estimate_minutes?: number | null;
          remaining_estimate_minutes?: number | null;
          time_spent_minutes?: number;
          backlog_rank?: number;
          start_date?: string | null;
          completed_at?: string | null;
          component_id?: string | null;
          release_id?: string | null;
          template_id?: string | null;
        };
        Update: {
          id?: string;
          org_id?: string;
          team_id?: string | null;
          title?: string;
          description?: string | null;
          status?: TaskStatus;
          priority?: TaskPriority;
          due_date?: string | null;
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
          deleted_at?: string | null;
          project_id?: string | null;
          sprint_id?: string | null;
          parent_task_id?: string | null;
          issue_key?: string | null;
          issue_type?: IssueType | null;
          workflow_status_id?: string | null;
          story_points?: number | null;
          original_estimate_minutes?: number | null;
          remaining_estimate_minutes?: number | null;
          time_spent_minutes?: number;
          backlog_rank?: number;
          start_date?: string | null;
          completed_at?: string | null;
          component_id?: string | null;
          release_id?: string | null;
          template_id?: string | null;
        };
      };
      task_assignees: {
        Row: {
          task_id: string;
          user_id: string;
        };
        Insert: {
          task_id: string;
          user_id: string;
        };
        Update: {
          task_id?: string;
          user_id?: string;
        };
      };
      task_dependencies: {
        Row: {
          task_id: string;
          depends_on_task_id: string;
        };
        Insert: {
          task_id: string;
          depends_on_task_id: string;
        };
        Update: {
          task_id?: string;
          depends_on_task_id?: string;
        };
      };
      task_comments: {
        Row: {
          id: string;
          task_id: string;
          user_id: string | null;
          body: string;
          created_at: string;
        };
        Insert: {
          id?: string;
          task_id: string;
          user_id?: string | null;
          body: string;
          created_at?: string;
        };
        Update: {
          id?: string;
          task_id?: string;
          user_id?: string | null;
          body?: string;
          created_at?: string;
        };
      };
      task_attachments: {
        Row: {
          id: string;
          task_id: string;
          file_url: string;
          file_name: string | null;
          uploaded_by: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          task_id: string;
          file_url: string;
          file_name?: string | null;
          uploaded_by?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          task_id?: string;
          file_url?: string;
          file_name?: string | null;
          uploaded_by?: string | null;
          created_at?: string;
        };
      };
      notifications: {
        Row: {
          id: string;
          user_id: string;
          type: string;
          payload: Json | null;
          read_at: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          type: string;
          payload?: Json | null;
          read_at?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          type?: string;
          payload?: Json | null;
          read_at?: string | null;
          created_at?: string;
        };
      };
      activity_logs: {
        Row: {
          id: string;
          org_id: string;
          actor_id: string | null;
          action: string;
          entity: string;
          entity_id: string | null;
          diff: Json | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          org_id: string;
          actor_id?: string | null;
          action: string;
          entity: string;
          entity_id?: string | null;
          diff?: Json | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          org_id?: string;
          actor_id?: string | null;
          action?: string;
          entity?: string;
          entity_id?: string | null;
          diff?: Json | null;
          created_at?: string;
        };
      };
      subscriptions: {
        Row: {
          org_id: string;
          plan: string;
          status: string;
          stripe_customer_id: string | null;
          stripe_subscription_id: string | null;
          cancel_at_period_end?: boolean | null;
          current_period_start?: string | null;
          current_period_end?: string | null;
          updated_at: string;
        };
        Insert: {
          org_id: string;
          plan: string;
          status: string;
          stripe_customer_id?: string | null;
          stripe_subscription_id?: string | null;
          cancel_at_period_end?: boolean | null;
          current_period_start?: string | null;
          current_period_end?: string | null;
          updated_at?: string;
        };
        Update: {
          org_id?: string;
          plan?: string;
          status?: string;
          stripe_customer_id?: string | null;
          stripe_subscription_id?: string | null;
          cancel_at_period_end?: boolean | null;
          current_period_start?: string | null;
          current_period_end?: string | null;
          updated_at?: string;
        };
      };
      projects: {
        Row: {
          id: string;
          org_id: string;
          key: string;
          name: string;
          description: string | null;
          team_id: string | null;
          lead_user_id: string | null;
          default_workflow_id: string | null;
          next_issue_number: number;
          created_by: string | null;
          created_at: string;
          updated_at: string;
          deleted_at: string | null;
        };
        Insert: {
          id?: string;
          org_id: string;
          key: string;
          name: string;
          description?: string | null;
          team_id?: string | null;
          lead_user_id?: string | null;
          default_workflow_id?: string | null;
          next_issue_number?: number;
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
          deleted_at?: string | null;
        };
        Update: {
          id?: string;
          org_id?: string;
          key?: string;
          name?: string;
          description?: string | null;
          team_id?: string | null;
          lead_user_id?: string | null;
          default_workflow_id?: string | null;
          next_issue_number?: number;
          created_at?: string;
          updated_at?: string;
          deleted_at?: string | null;
        };
      };
      project_members: {
        Row: {
          project_id: string;
          user_id: string;
          org_id: string;
          project_role: "lead" | "member" | "viewer";
          created_at: string;
        };
        Insert: {
          project_id: string;
          user_id: string;
          org_id: string;
          project_role?: "lead" | "member" | "viewer";
          created_at?: string;
        };
        Update: {
          project_role?: "lead" | "member" | "viewer";
        };
      };
      workflows: {
        Row: {
          id: string;
          org_id: string;
          project_id: string;
          name: string;
          is_default: boolean;
          created_at: string;
          updated_at: string;
          deleted_at: string | null;
        };
        Insert: {
          id?: string;
          org_id: string;
          project_id: string;
          name: string;
          is_default?: boolean;
          created_at?: string;
          updated_at?: string;
          deleted_at?: string | null;
        };
        Update: {
          name?: string;
          is_default?: boolean;
          updated_at?: string;
          deleted_at?: string | null;
        };
      };
      workflow_statuses: {
        Row: {
          id: string;
          org_id: string;
          workflow_id: string;
          slug: string;
          name: string;
          category: WorkflowCategory;
          color: string;
          position: number;
          created_at: string;
        };
        Insert: {
          id?: string;
          org_id: string;
          workflow_id: string;
          slug: string;
          name: string;
          category: WorkflowCategory;
          color?: string;
          position?: number;
          created_at?: string;
        };
        Update: {
          slug?: string;
          name?: string;
          category?: WorkflowCategory;
          color?: string;
          position?: number;
        };
      };
      workflow_transitions: {
        Row: {
          id: string;
          org_id: string;
          workflow_id: string;
          from_status_id: string;
          to_status_id: string;
          name: string;
          required_fields: Json;
          allowed_roles: string[];
          created_at: string;
        };
        Insert: {
          id?: string;
          org_id: string;
          workflow_id: string;
          from_status_id: string;
          to_status_id: string;
          name: string;
          required_fields?: Json;
          allowed_roles?: string[];
          created_at?: string;
        };
        Update: {
          name?: string;
          required_fields?: Json;
          allowed_roles?: string[];
        };
      };
      sprints: {
        Row: {
          id: string;
          org_id: string;
          project_id: string;
          name: string;
          goal: string | null;
          state: SprintState;
          capacity_points: number | null;
          start_date: string | null;
          end_date: string | null;
          completed_at: string | null;
          created_by: string | null;
          created_at: string;
          updated_at: string;
          deleted_at: string | null;
        };
        Insert: {
          id?: string;
          org_id: string;
          project_id: string;
          name: string;
          goal?: string | null;
          state?: SprintState;
          capacity_points?: number | null;
          start_date?: string | null;
          end_date?: string | null;
          completed_at?: string | null;
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
          deleted_at?: string | null;
        };
        Update: {
          name?: string;
          goal?: string | null;
          state?: SprintState;
          capacity_points?: number | null;
          start_date?: string | null;
          end_date?: string | null;
          completed_at?: string | null;
          updated_at?: string;
          deleted_at?: string | null;
        };
      };
      task_links: {
        Row: {
          id: string;
          org_id: string;
          source_task_id: string;
          target_task_id: string;
          link_type: TaskLinkType;
          created_by: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          org_id: string;
          source_task_id: string;
          target_task_id: string;
          link_type: TaskLinkType;
          created_by?: string | null;
          created_at?: string;
        };
        Update: {
          link_type?: TaskLinkType;
        };
      };
      task_work_logs: {
        Row: {
          id: string;
          org_id: string;
          task_id: string;
          user_id: string;
          minutes_spent: number;
          note: string | null;
          logged_at: string;
          created_at: string;
          deleted_at: string | null;
        };
        Insert: {
          id?: string;
          org_id: string;
          task_id: string;
          user_id: string;
          minutes_spent: number;
          note?: string | null;
          logged_at?: string;
          created_at?: string;
          deleted_at?: string | null;
        };
        Update: {
          minutes_spent?: number;
          note?: string | null;
          deleted_at?: string | null;
        };
      };
      custom_field_definitions: {
        Row: {
          id: string;
          org_id: string;
          project_id: string;
          name: string;
          field_key: string;
          field_type: CustomFieldType;
          options_json: Json;
          formula_expr: string | null;
          is_required: boolean;
          position: number;
          created_at: string;
          deleted_at: string | null;
        };
        Insert: {
          id?: string;
          org_id: string;
          project_id: string;
          name: string;
          field_key: string;
          field_type: CustomFieldType;
          options_json?: Json;
          formula_expr?: string | null;
          is_required?: boolean;
          position?: number;
          created_at?: string;
          deleted_at?: string | null;
        };
        Update: {
          name?: string;
          options_json?: Json;
          formula_expr?: string | null;
          is_required?: boolean;
          position?: number;
          deleted_at?: string | null;
        };
      };
      custom_field_values: {
        Row: {
          id: string;
          org_id: string;
          task_id: string;
          field_id: string;
          value_json: Json | null;
          updated_by: string | null;
          updated_at: string;
        };
        Insert: {
          id?: string;
          org_id: string;
          task_id: string;
          field_id: string;
          value_json?: Json | null;
          updated_by?: string | null;
          updated_at?: string;
        };
        Update: {
          value_json?: Json | null;
          updated_by?: string | null;
          updated_at?: string;
        };
      };
      project_views: {
        Row: {
          id: string;
          org_id: string;
          project_id: string;
          user_id: string | null;
          name: string;
          view_type: ProjectViewType;
          is_shared: boolean;
          config_json: Json;
          created_at: string;
          updated_at: string;
          deleted_at: string | null;
        };
        Insert: {
          id?: string;
          org_id: string;
          project_id: string;
          user_id?: string | null;
          name: string;
          view_type: ProjectViewType;
          is_shared?: boolean;
          config_json?: Json;
          created_at?: string;
          updated_at?: string;
          deleted_at?: string | null;
        };
        Update: {
          name?: string;
          view_type?: ProjectViewType;
          is_shared?: boolean;
          config_json?: Json;
          updated_at?: string;
          deleted_at?: string | null;
        };
      };
      labels: {
        Row: {
          id: string;
          org_id: string;
          project_id: string | null;
          name: string;
          color: string;
          created_at: string;
          deleted_at: string | null;
        };
        Insert: {
          id?: string;
          org_id: string;
          project_id?: string | null;
          name: string;
          color?: string;
          created_at?: string;
          deleted_at?: string | null;
        };
        Update: {
          name?: string;
          color?: string;
          deleted_at?: string | null;
        };
      };
      task_labels: {
        Row: {
          org_id: string;
          task_id: string;
          label_id: string;
        };
        Insert: {
          org_id: string;
          task_id: string;
          label_id: string;
        };
        Update: {
          label_id?: string;
        };
      };
      project_components: {
        Row: {
          id: string;
          org_id: string;
          project_id: string;
          name: string;
          description: string | null;
          lead_user_id: string | null;
          created_at: string;
          deleted_at: string | null;
        };
        Insert: {
          id?: string;
          org_id: string;
          project_id: string;
          name: string;
          description?: string | null;
          lead_user_id?: string | null;
          created_at?: string;
          deleted_at?: string | null;
        };
        Update: {
          name?: string;
          description?: string | null;
          lead_user_id?: string | null;
          deleted_at?: string | null;
        };
      };
      project_releases: {
        Row: {
          id: string;
          org_id: string;
          project_id: string;
          name: string;
          description: string | null;
          status: "unreleased" | "released" | "archived";
          release_date: string | null;
          released_at: string | null;
          created_at: string;
          deleted_at: string | null;
        };
        Insert: {
          id?: string;
          org_id: string;
          project_id: string;
          name: string;
          description?: string | null;
          status?: "unreleased" | "released" | "archived";
          release_date?: string | null;
          released_at?: string | null;
          created_at?: string;
          deleted_at?: string | null;
        };
        Update: {
          name?: string;
          description?: string | null;
          status?: "unreleased" | "released" | "archived";
          release_date?: string | null;
          released_at?: string | null;
          deleted_at?: string | null;
        };
      };
      task_watchers: {
        Row: {
          org_id: string;
          task_id: string;
          user_id: string;
          created_at: string;
        };
        Insert: {
          org_id: string;
          task_id: string;
          user_id: string;
          created_at?: string;
        };
        Update: {
          user_id?: string;
        };
      };
      task_templates: {
        Row: {
          id: string;
          org_id: string;
          project_id: string | null;
          name: string;
          issue_type: IssueType;
          title_template: string;
          description_template: string | null;
          priority: TaskPriority;
          story_points: number | null;
          default_labels: string[];
          default_subtasks: string[];
          created_by: string | null;
          created_at: string;
          deleted_at: string | null;
        };
        Insert: {
          id?: string;
          org_id: string;
          project_id?: string | null;
          name: string;
          issue_type?: IssueType;
          title_template: string;
          description_template?: string | null;
          priority?: TaskPriority;
          story_points?: number | null;
          default_labels?: string[];
          default_subtasks?: string[];
          created_by?: string | null;
          created_at?: string;
          deleted_at?: string | null;
        };
        Update: {
          name?: string;
          issue_type?: IssueType;
          title_template?: string;
          description_template?: string | null;
          priority?: TaskPriority;
          story_points?: number | null;
          default_labels?: string[];
          default_subtasks?: string[];
          deleted_at?: string | null;
        };
      };
      recurring_task_rules: {
        Row: {
          id: string;
          org_id: string;
          project_id: string | null;
          template_id: string | null;
          title: string;
          description: string | null;
          issue_type: IssueType;
          priority: TaskPriority;
          team_id: string | null;
          assignee_ids: string[];
          frequency: "daily" | "weekly" | "monthly" | "cron";
          cron_expr: string | null;
          next_run_at: string;
          last_run_at: string | null;
          is_active: boolean;
          created_by: string | null;
          created_at: string;
          deleted_at: string | null;
        };
        Insert: {
          id?: string;
          org_id: string;
          project_id?: string | null;
          template_id?: string | null;
          title: string;
          description?: string | null;
          issue_type?: IssueType;
          priority?: TaskPriority;
          team_id?: string | null;
          assignee_ids?: string[];
          frequency: "daily" | "weekly" | "monthly" | "cron";
          cron_expr?: string | null;
          next_run_at: string;
          last_run_at?: string | null;
          is_active?: boolean;
          created_by?: string | null;
          created_at?: string;
          deleted_at?: string | null;
        };
        Update: {
          title?: string;
          description?: string | null;
          issue_type?: IssueType;
          priority?: TaskPriority;
          team_id?: string | null;
          assignee_ids?: string[];
          frequency?: "daily" | "weekly" | "monthly" | "cron";
          cron_expr?: string | null;
          next_run_at?: string;
          last_run_at?: string | null;
          is_active?: boolean;
          deleted_at?: string | null;
        };
      };
      org_feature_flags: {
        Row: {
          id: string;
          org_id: string;
          flag_key: string;
          enabled: boolean;
          updated_by: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          org_id: string;
          flag_key: string;
          enabled?: boolean;
          updated_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          org_id?: string;
          flag_key?: string;
          enabled?: boolean;
          updated_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
      };
      email_dlq: {
        Row: {
          id: string;
          recipient_email: string;
          subject: string;
          html: string;
          status: string;
          retry_count: number;
          last_error: string | null;
          org_id: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          recipient_email: string;
          subject: string;
          html: string;
          status?: string;
          retry_count?: number;
          last_error?: string | null;
          org_id?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          recipient_email?: string;
          subject?: string;
          html?: string;
          status?: string;
          retry_count?: number;
          last_error?: string | null;
          org_id?: string | null;
          created_at?: string;
          updated_at?: string;
        };
      };
      saved_filters: {
        Row: {
          id: string;
          org_id: string;
          user_id: string;
          name: string;
          tql_query: string;
          filter_json: Json;
          is_shared: boolean;
          is_quick_filter: boolean;
          created_at: string;
          updated_at: string;
          deleted_at: string | null;
        };
        Insert: {
          id?: string;
          org_id: string;
          user_id: string;
          name: string;
          tql_query?: string;
          filter_json?: Json;
          is_shared?: boolean;
          is_quick_filter?: boolean;
          created_at?: string;
          updated_at?: string;
          deleted_at?: string | null;
        };
        Update: {
          name?: string;
          tql_query?: string;
          filter_json?: Json;
          is_shared?: boolean;
          is_quick_filter?: boolean;
          updated_at?: string;
          deleted_at?: string | null;
        };
      };
      filter_subscriptions: {
        Row: {
          id: string;
          org_id: string;
          filter_id: string;
          user_id: string;
          frequency: "daily" | "weekly";
          is_active: boolean;
          last_sent_at: string | null;
          next_run_at: string;
          created_at: string;
          deleted_at: string | null;
        };
        Insert: {
          id?: string;
          org_id: string;
          filter_id: string;
          user_id: string;
          frequency?: "daily" | "weekly";
          is_active?: boolean;
          last_sent_at?: string | null;
          next_run_at?: string;
          created_at?: string;
          deleted_at?: string | null;
        };
        Update: {
          frequency?: "daily" | "weekly";
          is_active?: boolean;
          last_sent_at?: string | null;
          next_run_at?: string;
          deleted_at?: string | null;
        };
      };
      recent_searches: {
        Row: {
          id: string;
          org_id: string;
          user_id: string;
          query_text: string;
          scope: string;
          created_at: string;
        };
        Insert: {
          id?: string;
          org_id: string;
          user_id: string;
          query_text: string;
          scope?: string;
          created_at?: string;
        };
        Update: {
          query_text?: string;
          scope?: string;
        };
      };
      task_status_history: {
        Row: {
          id: string;
          org_id: string;
          task_id: string;
          from_status: string | null;
          to_status: string;
          changed_by: string | null;
          changed_at: string;
        };
        Insert: {
          id?: string;
          org_id: string;
          task_id: string;
          from_status?: string | null;
          to_status: string;
          changed_by?: string | null;
          changed_at?: string;
        };
        Update: {
          to_status?: string;
        };
      };
      analytics_reports: {
        Row: {
          id: string;
          org_id: string;
          user_id: string;
          name: string;
          report_type: "burndown" | "burnup" | "velocity" | "cfd" | "cycle_time" | "workload" | "custom";
          config: Json;
          is_shared: boolean;
          created_at: string;
          updated_at: string;
          deleted_at: string | null;
        };
        Insert: {
          id?: string;
          org_id: string;
          user_id: string;
          name: string;
          report_type?: "burndown" | "burnup" | "velocity" | "cfd" | "cycle_time" | "workload" | "custom";
          config?: Json;
          is_shared?: boolean;
          created_at?: string;
          updated_at?: string;
          deleted_at?: string | null;
        };
        Update: {
          name?: string;
          report_type?: "burndown" | "burnup" | "velocity" | "cfd" | "cycle_time" | "workload" | "custom";
          config?: Json;
          is_shared?: boolean;
          updated_at?: string;
          deleted_at?: string | null;
        };
      };
      report_schedules: {
        Row: {
          id: string;
          org_id: string;
          report_id: string;
          user_id: string;
          frequency: "daily" | "weekly" | "monthly";
          is_active: boolean;
          last_sent_at: string | null;
          next_run_at: string;
          created_at: string;
          deleted_at: string | null;
        };
        Insert: {
          id?: string;
          org_id: string;
          report_id: string;
          user_id: string;
          frequency?: "daily" | "weekly" | "monthly";
          is_active?: boolean;
          last_sent_at?: string | null;
          next_run_at?: string;
          created_at?: string;
          deleted_at?: string | null;
        };
        Update: {
          frequency?: "daily" | "weekly" | "monthly";
          is_active?: boolean;
          last_sent_at?: string | null;
          next_run_at?: string;
          deleted_at?: string | null;
        };
      };
      automation_rules: {
        Row: {
          id: string;
          org_id: string;
          project_id: string | null;
          name: string;
          trigger_type: "task.created" | "task.updated" | "task.status_changed" | "task.comment_added";
          condition_json: Json;
          action_json: Json;
          is_active: boolean;
          run_count: number;
          last_run_at: string | null;
          created_by: string | null;
          created_at: string;
          updated_at: string;
          deleted_at: string | null;
        };
        Insert: {
          id?: string;
          org_id: string;
          project_id?: string | null;
          name: string;
          trigger_type: "task.created" | "task.updated" | "task.status_changed" | "task.comment_added";
          condition_json?: Json;
          action_json?: Json;
          is_active?: boolean;
          created_by?: string | null;
        };
        Update: {
          name?: string;
          condition_json?: Json;
          action_json?: Json;
          is_active?: boolean;
          run_count?: number;
          last_run_at?: string | null;
          deleted_at?: string | null;
        };
      };
      api_keys: {
        Row: {
          id: string;
          org_id: string;
          name: string;
          key_prefix: string;
          key_hash: string;
          scopes: string[];
          last_used_at: string | null;
          expires_at: string | null;
          revoked_at: string | null;
          created_by: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          org_id: string;
          name: string;
          key_prefix: string;
          key_hash: string;
          scopes?: string[];
          expires_at?: string | null;
          created_by?: string | null;
        };
        Update: {
          last_used_at?: string | null;
          revoked_at?: string | null;
        };
      };
      webhook_endpoints: {
        Row: {
          id: string;
          org_id: string;
          name: string;
          url: string;
          secret_encrypted: string;
          events: string[];
          is_active: boolean;
          created_by: string | null;
          created_at: string;
          deleted_at: string | null;
        };
        Insert: {
          id?: string;
          org_id: string;
          name: string;
          url: string;
          secret_encrypted: string;
          events?: string[];
          is_active?: boolean;
          created_by?: string | null;
        };
        Update: {
          name?: string;
          url?: string;
          events?: string[];
          is_active?: boolean;
          deleted_at?: string | null;
        };
      };
      webhook_deliveries: {
        Row: {
          id: string;
          org_id: string;
          endpoint_id: string;
          event_type: string;
          payload: Json;
          status: "pending" | "delivered" | "dead_letter";
          attempts: number;
          next_retry_at: string;
          last_status_code: number | null;
          last_error: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          org_id: string;
          endpoint_id: string;
          event_type: string;
          payload?: Json;
          status?: "pending" | "delivered" | "dead_letter";
          attempts?: number;
          next_retry_at?: string;
          last_status_code?: number | null;
          last_error?: string | null;
        };
        Update: {
          status?: "pending" | "delivered" | "dead_letter";
          attempts?: number;
          next_retry_at?: string;
          last_status_code?: number | null;
          last_error?: string | null;
        };
      };
      incoming_webhook_tokens: {
        Row: {
          id: string;
          org_id: string;
          project_id: string | null;
          name: string;
          token_hash: string;
          is_active: boolean;
          created_by: string | null;
          created_at: string;
          deleted_at: string | null;
        };
        Insert: {
          id?: string;
          org_id: string;
          project_id?: string | null;
          name: string;
          token_hash: string;
          is_active?: boolean;
          created_by?: string | null;
        };
        Update: {
          is_active?: boolean;
          deleted_at?: string | null;
        };
      };
      integration_connections: {
        Row: {
          id: string;
          org_id: string;
          provider: "slack" | "google_calendar" | "github" | "gitlab" | "figma" | "google_drive" | "email_to_task";
          config_json: Json;
          encrypted_tokens: string | null;
          is_active: boolean;
          created_by: string | null;
          created_at: string;
          updated_at: string;
          deleted_at: string | null;
        };
        Insert: {
          id?: string;
          org_id: string;
          provider: "slack" | "google_calendar" | "github" | "gitlab" | "figma" | "google_drive" | "email_to_task";
          config_json?: Json;
          encrypted_tokens?: string | null;
          is_active?: boolean;
          created_by?: string | null;
        };
        Update: {
          config_json?: Json;
          encrypted_tokens?: string | null;
          is_active?: boolean;
          updated_at?: string;
          deleted_at?: string | null;
        };
      };
      channels: {
        Row: {
          id: string;
          org_id: string;
          name: string;
          topic: string | null;
          channel_type: "public" | "private" | "project" | "team" | "dm" | "group_dm";
          project_id: string | null;
          team_id: string | null;
          is_archived: boolean;
          retention_days: number | null;
          created_by: string | null;
          created_at: string;
          updated_at: string;
          deleted_at: string | null;
        };
        Insert: {
          id?: string;
          org_id: string;
          name: string;
          topic?: string | null;
          channel_type?: "public" | "private" | "project" | "team" | "dm" | "group_dm";
          project_id?: string | null;
          team_id?: string | null;
          is_archived?: boolean;
          retention_days?: number | null;
          created_by?: string | null;
        };
        Update: {
          name?: string;
          topic?: string | null;
          is_archived?: boolean;
          retention_days?: number | null;
          deleted_at?: string | null;
        };
      };
      messages: {
        Row: {
          id: string;
          org_id: string;
          channel_id: string;
          parent_message_id: string | null;
          sender_id: string | null;
          body: string;
          attachments_json: Json;
          linked_task_id: string | null;
          is_pinned: boolean;
          edited_at: string | null;
          deleted_at: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          org_id: string;
          channel_id: string;
          parent_message_id?: string | null;
          sender_id?: string | null;
          body: string;
          attachments_json?: Json;
          linked_task_id?: string | null;
          is_pinned?: boolean;
        };
        Update: {
          body?: string;
          is_pinned?: boolean;
          edited_at?: string | null;
          deleted_at?: string | null;
        };
      };
      guest_invitations: {
        Row: {
          id: string;
          org_id: string;
          email: string;
          channel_ids: string[];
          project_ids: string[];
          expires_at: string;
          invited_by: string | null;
          accepted_by: string | null;
          revoked_at: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          org_id: string;
          email: string;
          channel_ids?: string[];
          project_ids?: string[];
          expires_at: string;
          invited_by?: string | null;
        };
        Update: {
          accepted_by?: string | null;
          revoked_at?: string | null;
        };
      };
      doc_spaces: {
        Row: {
          id: string;
          org_id: string;
          key: string;
          name: string;
          description: string | null;
          is_private: boolean;
          created_by: string | null;
          created_at: string;
          updated_at: string;
          deleted_at: string | null;
        };
        Insert: {
          id?: string;
          org_id: string;
          key: string;
          name: string;
          description?: string | null;
          is_private?: boolean;
          created_by?: string | null;
        };
        Update: {
          name?: string;
          description?: string | null;
          is_private?: boolean;
          deleted_at?: string | null;
        };
      };
      doc_pages: {
        Row: {
          id: string;
          org_id: string;
          space_id: string;
          parent_page_id: string | null;
          title: string;
          slug: string;
          content_html: string;
          content_markdown: string;
          position: number;
          is_template: boolean;
          linked_task_ids: string[];
          created_by: string | null;
          updated_by: string | null;
          created_at: string;
          updated_at: string;
          deleted_at: string | null;
        };
        Insert: {
          id?: string;
          org_id: string;
          space_id: string;
          parent_page_id?: string | null;
          title: string;
          slug: string;
          content_html?: string;
          content_markdown?: string;
          position?: number;
          is_template?: boolean;
          linked_task_ids?: string[];
          created_by?: string | null;
          updated_by?: string | null;
        };
        Update: {
          parent_page_id?: string | null;
          title?: string;
          slug?: string;
          content_html?: string;
          content_markdown?: string;
          position?: number;
          linked_task_ids?: string[];
          updated_by?: string | null;
          updated_at?: string;
          deleted_at?: string | null;
        };
      };
      doc_page_versions: {
        Row: {
          id: string;
          org_id: string;
          page_id: string;
          version_number: number;
          title: string;
          content_html: string;
          content_markdown: string;
          edited_by: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          org_id: string;
          page_id: string;
          version_number: number;
          title: string;
          content_html?: string;
          content_markdown?: string;
          edited_by?: string | null;
        };
        Update: {
          title?: string;
        };
      };
      whiteboards: {
        Row: {
          id: string;
          org_id: string;
          space_id: string | null;
          title: string;
          canvas_json: Json;
          created_by: string | null;
          updated_at: string;
          deleted_at: string | null;
        };
        Insert: {
          id?: string;
          org_id: string;
          space_id?: string | null;
          title: string;
          canvas_json?: Json;
          created_by?: string | null;
        };
        Update: {
          title?: string;
          canvas_json?: Json;
          updated_at?: string;
          deleted_at?: string | null;
        };
      };
      huddles: {
        Row: {
          id: string;
          org_id: string;
          channel_id: string | null;
          started_by: string;
          is_locked: boolean;
          started_at: string;
          ended_at: string | null;
        };
        Insert: {
          id?: string;
          org_id: string;
          channel_id?: string | null;
          started_by: string;
          is_locked?: boolean;
          started_at?: string;
          ended_at?: string | null;
        };
        Update: {
          is_locked?: boolean;
          ended_at?: string | null;
        };
      };
      huddle_participants: {
        Row: {
          huddle_id: string;
          user_id: string;
          org_id: string;
          joined_at: string;
          left_at: string | null;
        };
        Insert: {
          huddle_id: string;
          user_id: string;
          org_id: string;
          joined_at?: string;
          left_at?: string | null;
        };
        Update: {
          left_at?: string | null;
        };
      };
      ephemeral_media: {
        Row: {
          id: string;
          org_id: string;
          sender_id: string;
          channel_id: string | null;
          dm_recipient_id: string | null;
          object_key: string | null;
          mime_type: string;
          size_bytes: number;
          duration_sec: number;
          delete_policy: string;
          expires_at: string;
          created_at: string;
          deleted_at: string | null;
        };
        Insert: {
          id?: string;
          org_id: string;
          sender_id: string;
          channel_id?: string | null;
          dm_recipient_id?: string | null;
          object_key?: string | null;
          mime_type: string;
          size_bytes: number;
          duration_sec: number;
          delete_policy?: string;
          expires_at: string;
        };
        Update: {
          object_key?: string | null;
          deleted_at?: string | null;
        };
      };
      ephemeral_media_views: {
        Row: {
          media_id: string;
          user_id: string;
          org_id: string;
          playback_token_hash: string;
          issued_at: string;
          played_at: string | null;
        };
        Insert: {
          media_id: string;
          user_id: string;
          org_id: string;
          playback_token_hash: string;
          issued_at?: string;
          played_at?: string | null;
        };
        Update: {
          played_at?: string | null;
        };
      };
      custom_roles: {
        Row: {
          id: string;
          org_id: string;
          name: string;
          base_role: "manager" | "employee";
          permissions: string[];
          created_by: string | null;
          created_at: string;
          deleted_at: string | null;
        };
        Insert: {
          id?: string;
          org_id: string;
          name: string;
          base_role: "manager" | "employee";
          permissions?: string[];
          created_by?: string | null;
        };
        Update: {
          name?: string;
          base_role?: "manager" | "employee";
          permissions?: string[];
          deleted_at?: string | null;
        };
      };
      org_security_policies: {
        Row: {
          org_id: string;
          require_mfa: boolean;
          session_timeout_minutes: number;
          ip_allowlist_cidrs: string[];
          data_retention_days: number;
          guest_max_expiry_days: number;
          sso_config: Json;
          updated_at: string;
        };
        Insert: {
          org_id: string;
          require_mfa?: boolean;
          session_timeout_minutes?: number;
          ip_allowlist_cidrs?: string[];
          data_retention_days?: number;
          guest_max_expiry_days?: number;
          sso_config?: Json;
        };
        Update: {
          require_mfa?: boolean;
          session_timeout_minutes?: number;
          ip_allowlist_cidrs?: string[];
          data_retention_days?: number;
          guest_max_expiry_days?: number;
          sso_config?: Json;
          updated_at?: string;
        };
      };
      user_mfa_enrollments: {
        Row: {
          user_id: string;
          org_id: string;
          totp_secret_encrypted: string;
          recovery_code_hashes: string[];
          enabled: boolean;
          verified_at: string | null;
          updated_at: string;
        };
        Insert: {
          user_id: string;
          org_id: string;
          totp_secret_encrypted: string;
          recovery_code_hashes?: string[];
          enabled?: boolean;
          verified_at?: string | null;
        };
        Update: {
          totp_secret_encrypted?: string;
          recovery_code_hashes?: string[];
          enabled?: boolean;
          verified_at?: string | null;
          updated_at?: string;
        };
      };
      user_security_sessions: {
        Row: {
          id: string;
          org_id: string;
          user_id: string;
          ip_address: string | null;
          user_agent: string | null;
          last_seen_at: string;
          revoked_at: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          org_id: string;
          user_id: string;
          ip_address?: string | null;
          user_agent?: string | null;
        };
        Update: {
          last_seen_at?: string;
          revoked_at?: string | null;
        };
      };
      content_embeddings: {
        Row: {
          id: string;
          org_id: string;
          source_type: "task" | "doc" | "message";
          source_id: string;
          chunk_text: string;
          embedding: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          org_id: string;
          source_type: "task" | "doc" | "message";
          source_id: string;
          chunk_text: string;
          embedding: string;
          updated_at?: string;
        };
        Update: {
          chunk_text?: string;
          embedding?: string;
          updated_at?: string;
        };
      };
      service_queues: {
        Row: {
          id: string;
          org_id: string;
          project_id: string | null;
          name: string;
          sla_policy_json: Json;
          canned_responses_json: Json;
          created_by: string | null;
          created_at: string;
          deleted_at: string | null;
        };
        Insert: {
          id?: string;
          org_id: string;
          project_id?: string | null;
          name: string;
          sla_policy_json?: Json;
          canned_responses_json?: Json;
          created_by?: string | null;
        };
        Update: {
          name?: string;
          sla_policy_json?: Json;
          canned_responses_json?: Json;
          deleted_at?: string | null;
        };
      };
      service_requests: {
        Row: {
          id: string;
          org_id: string;
          queue_id: string;
          task_id: string | null;
          requester_id: string;
          subject: string;
          description: string;
          priority: "low" | "medium" | "high" | "urgent";
          status: "open" | "in_progress" | "resolved" | "closed";
          sla_due_at: string;
          breached_at: string | null;
          created_at: string;
          updated_at: string;
          deleted_at: string | null;
        };
        Insert: {
          id?: string;
          org_id: string;
          queue_id: string;
          task_id?: string | null;
          requester_id: string;
          subject: string;
          description?: string;
          priority?: "low" | "medium" | "high" | "urgent";
          status?: "open" | "in_progress" | "resolved" | "closed";
          sla_due_at: string;
        };
        Update: {
          status?: "open" | "in_progress" | "resolved" | "closed";
          breached_at?: string | null;
          updated_at?: string;
          deleted_at?: string | null;
        };
      };
      service_request_comments: {
        Row: {
          id: string;
          org_id: string;
          request_id: string;
          author_id: string;
          body: string;
          is_internal: boolean;
          created_at: string;
        };
        Insert: {
          id?: string;
          org_id: string;
          request_id: string;
          author_id: string;
          body: string;
          is_internal?: boolean;
        };
        Update: {
          body?: string;
        };
      };
      notification_preferences: {
        Row: {
          user_id: string;
          org_id: string;
          digest_frequency: "immediate" | "hourly" | "daily" | "off";
          quiet_hours_start: string | null;
          quiet_hours_end: string | null;
          web_push_subscription: Json | null;
          preferred_locale: "en" | "hi";
          updated_at: string;
        };
        Insert: {
          user_id: string;
          org_id: string;
          digest_frequency?: "immediate" | "hourly" | "daily" | "off";
          quiet_hours_start?: string | null;
          quiet_hours_end?: string | null;
          web_push_subscription?: Json | null;
          preferred_locale?: "en" | "hi";
        };
        Update: {
          digest_frequency?: "immediate" | "hourly" | "daily" | "off";
          quiet_hours_start?: string | null;
          quiet_hours_end?: string | null;
          web_push_subscription?: Json | null;
          preferred_locale?: "en" | "hi";
          updated_at?: string;
        };
      };
    };
  };
}
