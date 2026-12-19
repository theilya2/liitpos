import { createFileRoute } from "@tanstack/react-router";
import { InsightsPage } from "@/components/pos/insights-page";

export const Route = createFileRoute("/insights")({
  component: InsightsPage,
});
