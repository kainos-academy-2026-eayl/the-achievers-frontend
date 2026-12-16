import { readdirSync } from "node:fs";
import path from "node:path";

export const PRODUCT_IMAGE_FALLBACK = "/css/images/cc-icon.png";

const IMAGE_EXTENSIONS = new Set([".jpg", ".jpeg", ".png", ".webp"]);

// Photos live in public/images/products and are named after the product ID, e.g. calluminator.png.
export function loadProductImages(
	directory = path.join("public", "images", "products"),
): (productId: unknown) => string {
	const images = new Map<string, string>();
	try {
		for (const file of readdirSync(directory)) {
			const extension = path.extname(file).toLowerCase();
			if (!IMAGE_EXTENSIONS.has(extension)) continue;
			const productId = path.basename(file, path.extname(file));
			images.set(productId, `/images/products/${encodeURIComponent(file)}`);
		}
	} catch (error) {
		console.error("Failed to load product images", error);
	}

	return (productId) =>
		(typeof productId === "string" && images.get(productId)) ||
		PRODUCT_IMAGE_FALLBACK;
}
