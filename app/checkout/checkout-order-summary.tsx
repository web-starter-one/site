import Image from "next/image";
import { formatMoney, type CheckoutProductSummary } from "./checkout-types";

// Purely presentational — no Stripe hooks, no state. Renders immediately
// from public.products data the parent server component already
// fetched, so it's visible before the Payment Element has even started
// loading. One centered column at every width, matching the top of
// Stripe's own hosted payment-link pages: big centered image, name,
// price, description.
export default function CheckoutOrderSummary({
  product,
}: {
  product: CheckoutProductSummary;
}) {
  const priceLabel = formatMoney(product.priceAmount, product.currency);

  return (
    <div className="flex w-full flex-col items-center text-center">
      <div className="relative h-[180px] w-[180px] overflow-hidden rounded-2xl bg-page sm:h-[200px] sm:w-[200px]">
        {product.imageUrl ? (
          <Image
            src={product.imageUrl}
            alt={product.name}
            fill
            sizes="200px"
            className="object-cover"
            priority
            unoptimized={product.imageUrl.endsWith(".svg")}
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center text-muted">
            <svg
              viewBox="0 0 24 24"
              className="h-10 w-10"
              fill="none"
              stroke="currentColor"
              strokeWidth={1.6}
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <rect x="3.5" y="4.5" width="17" height="15" rx="2" />
              <circle cx="9" cy="10" r="1.5" />
              <path d="M4.5 16.5l4.5-4.5 3 3 3.5-4 4 4.5" />
            </svg>
          </div>
        )}
      </div>

      <h1 className="mt-5 text-xl font-medium text-ink">{product.name}</h1>
      <p className="mt-1 text-xl font-semibold text-ink">{priceLabel}</p>
      {product.description && (
        <p className="mt-2 max-w-[420px] text-base text-muted">
          {product.description}
        </p>
      )}
    </div>
  );
}
