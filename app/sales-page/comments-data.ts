// KIT-019 (J46): SEED_COMMENTS holds the site's own comments, from real
// customers. It starts empty. EXAMPLE_COMMENTS are made up to show what the
// section looks like; the page shows them until the site has comments of
// its own in SEED_COMMENTS.
export type SeedComment = {
  id: string;
  name: string;
  daysAgo: number;
  timeLabel: string;
  body: string;
  likes: number;
  avatarColor?: string;
  avatarKind?:
    | "swirl"
    | "gradient-initial"
    | "person"
    | "plant"
    | "sunrise"
    | "mug";
  gradientFrom?: string;
  gradientTo?: string;
};

export const SEED_COMMENTS: SeedComment[] = [];

export const EXAMPLE_COMMENTS: SeedComment[] = [
  {
    id: "example-1",
    name: "Maya Thompson",
    daysAgo: 6,
    timeLabel: "6 days ago",
    body: "Tried this over the weekend and it worked the first time. Wish I had found it sooner.",
    likes: 124,
    avatarColor: "#2563eb",
  },
  {
    id: "example-2",
    name: "Daniel Ruiz",
    daysAgo: 13,
    timeLabel: "1 week ago",
    body: "Clear and to the point. I had my first result in two days.",
    likes: 87,
    avatarColor: "#0f766e",
  },
  {
    id: "example-3",
    name: "Priya Nair",
    daysAgo: 21,
    timeLabel: "3 weeks ago",
    body: "I was skeptical, but the step-by-step part made it easy to follow.",
    likes: 41,
    avatarColor: "#b45309",
  },
  {
    id: "example-4",
    name: "Tom Becker",
    daysAgo: 34,
    timeLabel: "1 month ago",
    body: "Worth it for the bonuses alone.",
    likes: 19,
    avatarColor: "#7e22ce",
  },
];
