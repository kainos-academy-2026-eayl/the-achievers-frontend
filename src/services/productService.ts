import type { ProductClient } from "../clients/productClient";
import type { ProductViewModel } from "../models/productViewModel";

export const PRODUCT_SORT_OPTIONS = [
	"default",
	"most-reviewed",
	"top-rated",
	"price-low-high",
	"price-high-low",
] as const;

export type ProductSortOption = (typeof PRODUCT_SORT_OPTIONS)[number];

const priceFormatter = new Intl.NumberFormat("en-GB", {
	style: "currency",
	currency: "GBP",
});

export function isProductSortOption(value: string): value is ProductSortOption {
	return PRODUCT_SORT_OPTIONS.some((option) => option === value);
}

export function sortProducts(
	products: ProductViewModel[],
	sortOption: ProductSortOption,
): ProductViewModel[] {
	const sorted = [...products];

	switch (sortOption) {
		case "most-reviewed":
			return sorted.sort(
				(a, b) =>
					b.reviewCount - a.reviewCount || (b.rating ?? -1) - (a.rating ?? -1),
			);
		case "top-rated":
			return sorted.sort(
				(a, b) =>
					(b.rating ?? -1) - (a.rating ?? -1) || b.reviewCount - a.reviewCount,
			);
		case "price-low-high":
			return sorted.sort((a, b) => a.priceAmount - b.priceAmount);
		case "price-high-low":
			return sorted.sort((a, b) => b.priceAmount - a.priceAmount);
		default:
			return sorted;
	}
}

function isNonEmptyString(value: unknown): value is string {
	return typeof value === "string" && value.trim() !== "";
}

export function toProductViewModel(raw: unknown): ProductViewModel | null {
	if (typeof raw !== "object" || raw === null) {
		return null;
	}

	const {
		id,
		name,
		description,
		category,
		price,
		stock,
		inStock,
		rating,
		reviewCount,
	} = raw as Record<string, unknown>;

	if (
		!isNonEmptyString(id) ||
		!isNonEmptyString(name) ||
		!isNonEmptyString(description) ||
		!isNonEmptyString(category) ||
		typeof price !== "number" ||
		!Number.isFinite(price) ||
		price < 0
	) {
		return null;
	}

	const validRating =
		typeof rating === "number" && rating >= 0 && rating <= 5 ? rating : null;

	return {
		id,
		name: name.trim(),
		description: description.trim(),
		category: category.trim(),
		price: priceFormatter.format(price),
		priceAmount: price,
		inStock:
			typeof stock === "number" && Number.isSafeInteger(stock) && stock >= 0
				? stock > 0
				: typeof inStock === "boolean"
					? inStock
					: null,
		rating: validRating,
		ratingPercent: validRating === null ? 0 : (validRating / 5) * 100,
		reviewCount:
			typeof reviewCount === "number" &&
			Number.isInteger(reviewCount) &&
			reviewCount >= 0
				? reviewCount
				: 0,
	};
}

export function getCategories(products: ProductViewModel[]): string[] {
	return [...new Set(products.map((product) => product.category))].sort(
		(a, b) => a.localeCompare(b),
	);
}

export function filterByCategory(
	products: ProductViewModel[],
	category: string,
): ProductViewModel[] {
	return products.filter((product) => product.category === category);
}

export class ProductService {
	constructor(private readonly productClient: Pick<ProductClient, "getAll">) {}

	async getAll(): Promise<ProductViewModel[]> {
		const data = await this.productClient.getAll();

		if (!Array.isArray(data)) {
			throw new Error("Unexpected products response format");
		}

		return data
			.map(toProductViewModel)
			.filter((product): product is ProductViewModel => product !== null);
	}
}
