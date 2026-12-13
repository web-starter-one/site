// The kit's settings file. One place for what a site is called and what it
// turns on or off. It never holds a secret, so any file may read it.
// KIT-005 (J11): the monthly plan is off unless a site turns it on.
// KIT-007 (J33): the site's name comes from here.
// KIT-022 (J44): the address the site's Contact links write to.
// KIT-025 (J44): the business that runs the site, as the legal pages name it.
// KIT-033 (J60): selling is on from the start, so a new site's sales page,
// checkout and offers work at once with its demo products. A site that
// wants its selling pages out of reach for a while sets `selling` to false;
// then only the admin can look at them.
// KIT-034 (J64): which sales page visitors get. "video" is the page with
// the video player and the comments under it, light. "video-dark" is the
// same page in the dark look of a video site. "letter" has no video and no
// comments: a headline, a subheadline, then the copy. The admin can look
// at each of them with /?version=1, 2 or 3.
// KIT-035 (J13): the login page offers "Continue with Google" only when
// `googleSignIn` is true. A site sets it to true after it has turned on
// Google sign-in in its own Supabase project. Until then members sign in
// with the code the site emails them.
export const kitConfig: {
  siteName: string;
  supportEmail: string;
  businessName: string;
  businessAddress: string;
  selling: boolean;
  salesPage: "video" | "video-dark" | "letter";
  googleSignIn: boolean;
  monthlyPlan: boolean;
} = {
  siteName: "My Site",
  supportEmail: "support@example.com",
  businessName: "My Business LLC",
  businessAddress: "123 Example Street, Example City",
  selling: true,
  salesPage: "video",
  googleSignIn: false,
  monthlyPlan: false,
};
