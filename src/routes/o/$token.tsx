import { createFileRoute } from "@tanstack/react-router";
import { OrderPage } from "@/components/pos/order-page";
import { getOrderMenu } from "@/lib/pos/preorder.functions";

export const Route = createFileRoute("/o/$token")({
  head: () => ({
    meta: [{ title: "הזמנה מהנייד" }, { name: "robots", content: "noindex" }],
  }),
  loader: ({ params }) => getOrderMenu({ data: params.token }),
  component: function PreOrderRoute() {
    const data = Route.useLoaderData();
    const { token } = Route.useParams();
    return <OrderPage token={token} menu={data.menu} />;
  },
});
