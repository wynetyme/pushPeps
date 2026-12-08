export type Role = 'admin' | 'labeler';
export type Availability = 'in_stock' | 'low_stock' | 'out_of_stock' | 'unknown';
export type TaskStatus = 'open' | 'in_progress' | 'completed' | 'cancelled';
export type Profile = { id: string; name: string; role: Role; active: boolean; created_at: string };
export type Product = {
  id: string;
  name: string;
  variant: string;
  sku: string;
  unit: string;
  notes: string;
  image_url: string | null;
  availability: Availability;
  availability_changed_by: string | null;
  availability_changed_at: string | null;
  archived: boolean;
  version: number;
  created_at: string;
};
export type Addition = {
  id: string;
  product_id: string;
  quantity: number;
  effective_quantity: number;
  lot: string;
  note: string;
  actor_id: string;
  created_at: string;
  version: number;
};
export type Task = {
  id: string;
  product_id: string;
  quantity: number | null;
  priority: 'normal' | 'urgent';
  instructions: string;
  status: TaskStatus;
  progress: number;
  created_by: string;
  created_at: string;
  updated_by: string;
  updated_at: string;
  version: number;
};
export type Notice = {
  id: string;
  kind: 'stock' | 'request' | 'announcement' | 'progress' | 'review';
  title: string;
  body: string;
  product_id: string | null;
  task_id: string | null;
  audience: string;
  actor_id: string;
  created_at: string;
};
export type TaskEvent = {
  id: string;
  task_id: string;
  actor_id: string;
  action: string;
  note: string;
  created_at: string;
};
export type Audit = {
  id: number;
  actor_id: string;
  action: string;
  entity_id: string;
  detail: Record<string, unknown>;
  created_at: string;
};
export type Snapshot = {
  profiles: Profile[];
  products: Product[];
  additions: Addition[];
  tasks: Task[];
  notifications: Notice[];
  reads: { notification_id: string; user_id: string }[];
  acknowledgments: { task_id: string; user_id: string; created_at: string }[];
  events: TaskEvent[];
  audit: Audit[];
  totals: { product_id: string; bottles: number; entries: number }[];
  unread: number;
  noticeCount: number;
};
export const statusLabels: Record<Availability, string> = {
  in_stock: 'In Stock',
  low_stock: 'Low Stock',
  out_of_stock: 'Out of Stock',
  unknown: 'Unknown',
};
export const taskLabels: Record<TaskStatus, string> = {
  open: 'Open',
  in_progress: 'In Progress',
  completed: 'Completed',
  cancelled: 'Cancelled',
};
