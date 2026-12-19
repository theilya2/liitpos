import { createFileRoute } from "@tanstack/react-router";
import { KitchenPage } from "@/components/pos/kitchen-page";

export const Route = createFileRoute("/kitchen")({
  component: KitchenPage,
});
