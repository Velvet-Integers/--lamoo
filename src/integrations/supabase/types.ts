export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "17.2";
  };
  public: {
    Tables: {
      experiment_entries: {
        Row: {
          created_at: string;
          experiment_id: string;
          id: string;
          kind: string;
          payload: NonNullable<Json>;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          experiment_id: string;
          id?: string;
          kind: string;
          payload: NonNullable<Json>;
          user_id?: string;
        };
        Update: {
          created_at?: string;
          experiment_id?: string;
          id?: string;
          kind?: string;
          payload?: NonNullable<Json>;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "experiment_entries_experiment_id_fkey";
            columns: ["experiment_id"];
            isOneToOne: false;
            referencedRelation: "experiments";
            referencedColumns: ["id"];
          },
        ];
      };
      experiment_invites: {
        Row: {
          accepted_at: string | null;
          accepted_by: string | null;
          address: string;
          created_at: string;
          declined_at: string | null;
          experiment_id: string;
          id: string;
          invited_by: string;
          revoked_at: string | null;
          role: string;
        };
        ComputedFields: never;
        Insert: {
          accepted_at?: string | null;
          accepted_by?: string | null;
          address: string;
          created_at?: string;
          declined_at?: string | null;
          experiment_id: string;
          id?: string;
          invited_by: string;
          revoked_at?: string | null;
          role?: string;
        };
        Update: {
          accepted_at?: string | null;
          accepted_by?: string | null;
          address?: string;
          created_at?: string;
          declined_at?: string | null;
          experiment_id?: string;
          id?: string;
          invited_by?: string;
          revoked_at?: string | null;
          role?: string;
        };
        Relationships: [
          {
            foreignKeyName: "experiment_invites_experiment_id_fkey";
            columns: ["experiment_id"];
            isOneToOne: false;
            referencedRelation: "experiments";
            referencedColumns: ["id"];
          },
        ];
      };
      experiment_members: {
        Row: {
          address: string | null;
          display_name: string;
          experiment_id: string;
          joined_at: string;
          role: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          address?: string | null;
          display_name?: string;
          experiment_id: string;
          joined_at?: string;
          role?: string;
          user_id: string;
        };
        Update: {
          address?: string | null;
          display_name?: string;
          experiment_id?: string;
          joined_at?: string;
          role?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "experiment_members_experiment_id_fkey";
            columns: ["experiment_id"];
            isOneToOne: false;
            referencedRelation: "experiments";
            referencedColumns: ["id"];
          },
        ];
      };
      experiments: {
        Row: {
          data: NonNullable<Json>;
          id: string;
          invite_token: string | null;
          name: string;
          owner_id: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          data: NonNullable<Json>;
          id: string;
          invite_token?: string | null;
          name?: string;
          owner_id?: string;
          updated_at?: string;
        };
        Update: {
          data?: NonNullable<Json>;
          id?: string;
          invite_token?: string | null;
          name?: string;
          owner_id?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      projects: {
        Row: {
          data: NonNullable<Json>;
          id: string;
          name: string;
          owner_id: string;
          share_token: string | null;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          data: NonNullable<Json>;
          id: string;
          name?: string;
          owner_id?: string;
          share_token?: string | null;
          updated_at?: string;
        };
        Update: {
          data?: NonNullable<Json>;
          id?: string;
          name?: string;
          owner_id?: string;
          share_token?: string | null;
          updated_at?: string;
        };
        Relationships: [];
      };
      wallet_challenges: {
        Row: {
          address: string;
          consumed_at: string | null;
          created_at: string;
          expires_at: string;
          intent: string;
          ip_hash: string;
          message: string;
          nonce: string;
          origin: string;
          subject: string | null;
          user_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          address: string;
          consumed_at?: string | null;
          created_at?: string;
          expires_at: string;
          intent: string;
          ip_hash?: string;
          message: string;
          nonce: string;
          origin: string;
          subject?: string | null;
          user_id?: string | null;
        };
        Update: {
          address?: string;
          consumed_at?: string | null;
          created_at?: string;
          expires_at?: string;
          intent?: string;
          ip_hash?: string;
          message?: string;
          nonce?: string;
          origin?: string;
          subject?: string | null;
          user_id?: string | null;
        };
        Relationships: [];
      };
      wallet_links: {
        Row: {
          address: string;
          created_at: string;
          id: string;
          kind: string;
          revoked_at: string | null;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          address: string;
          created_at?: string;
          id?: string;
          kind: string;
          revoked_at?: string | null;
          user_id: string;
        };
        Update: {
          address?: string;
          created_at?: string;
          id?: string;
          kind?: string;
          revoked_at?: string | null;
          user_id?: string;
        };
        Relationships: [];
      };
      wallet_sessions: {
        Row: {
          address: string;
          created_at: string;
          expires_at: string;
          id: string;
          revoked_at: string | null;
          token_hash: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          address: string;
          created_at?: string;
          expires_at: string;
          id?: string;
          revoked_at?: string | null;
          token_hash: string;
          user_id: string;
        };
        Update: {
          address?: string;
          created_at?: string;
          expires_at?: string;
          id?: string;
          revoked_at?: string | null;
          token_hash?: string;
          user_id?: string;
        };
        Relationships: [];
      };
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
      get_shared_project: { Args: { _token: string }; Returns: Json };
      join_experiment: {
        Args: { _display_name: string; _token: string };
        Returns: string;
      };
      owned_experiment_ids: {
        Args: Record<PropertyKey, never>;
        Returns: string[];
      };
      user_experiment_ids: {
        Args: Record<PropertyKey, never>;
        Returns: string[];
      };
      wallet_replace_primary: {
        Args: { _address: string; _user: string };
        Returns: string;
      };
    };
    Enums: {
      [_ in never]: never;
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
};

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">;

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">];

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R;
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R;
      }
      ? R
      : never
    : never;

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema["Tables"] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I;
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I;
      }
      ? I
      : never
    : never;

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema["Tables"] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U;
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U;
      }
      ? U
      : never
    : never;

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    keyof DefaultSchema["Enums"] | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never;

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    keyof DefaultSchema["CompositeTypes"] | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never;

export const Constants = {
  public: {
    Enums: {},
  },
} as const;
