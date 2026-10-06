export interface Profile {
  id: string;
  username: string;
  display_name: string;
  bio: string;
  avatar_url: string | null;
  created_at: string;
}

export interface Post {
  id: string;
  user_id: string;
  image_url: string;
  caption: string;
  created_at: string;
}

export interface PostWithProfile extends Post {
  profiles: Pick<Profile, 'id' | 'username' | 'display_name' | 'avatar_url'>;
}

export interface Like {
  id: string;
  user_id: string;
  post_id: string;
  created_at: string;
}

export interface Comment {
  id: string;
  user_id: string;
  post_id: string;
  content: string;
  created_at: string;
}

export interface CommentWithProfile extends Comment {
  profiles: Pick<Profile, 'id' | 'username' | 'avatar_url'>;
}

export interface Follow {
  id: string;
  follower_id: string;
  following_id: string;
  created_at: string;
}

export type NotificationType = 'follow' | 'like' | 'comment';

export interface Notification {
  id: string;
  user_id: string;
  actor_id: string;
  type: NotificationType;
  post_id: string | null;
  created_at: string;
  read: boolean;
}

export interface NotificationWithActor extends Notification {
  actor: Pick<Profile, 'id' | 'username' | 'avatar_url'>;
}
