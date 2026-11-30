import EvolvedApp from "@/components/evolved-app";

// Every path (/, /profile/<username>, /leaderboard, …) renders the same client
// shell, which maps the URL to a view. Params aren't read here, so the route
// stays a static shell under Cache Components.
export default function Page() {
  return <EvolvedApp />;
}
