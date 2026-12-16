import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app";
import { ProductService } from "../src/services/productService";

function appWithProducts(data: unknown) {
    return createApp(new ProductService({ getAll: async () => data }));
}

const validProduct = {
    id: "p1",
    name: "Pro Series Maple Cue",
    description: "A balanced maple cue.",
    category: "Pool Cues",
    price: 89.99,
    rating: 4.5,
    reviewCount: 12,
};

const sortingProducts = [
    { ...validProduct, id: "mid", name: "Mid-price Cue", price: 50, rating: 3, reviewCount: 10 },
    { ...validProduct, id: "reviewed", name: "Most Reviewed Cue", price: 80, rating: 4.7, reviewCount: 20 },
    { ...validProduct, id: "cheap", name: "Cheap Cue", price: 10, rating: 4.9, reviewCount: 5 },
    { ...validProduct, id: "unrated", name: "Unrated Cue", price: 5, rating: null, reviewCount: 0 },
];

function productNamesInPage(html: string) {
    return [...html.matchAll(/class="product-name">([^<]+)<\/h2>/g)].map(
        ([, name]) => name,
    );
}

describe("GET /shop", () => {
    it("shows each product's photo and falls back to the icon when none exists", async () => {
        const response = await request(
            appWithProducts([
                { ...validProduct, id: "pro-series-maple-cue" },
                { ...validProduct, id: "no-photo", name: "Mystery Cue" },
            ]),
        ).get("/shop");

        expect(response.text).toContain(
            'src="/images/products/pro-series-maple-cue.jpeg" alt="" class="product-photo"',
        );
        expect(response.text).toContain(
            'data-product-image="/images/products/pro-series-maple-cue.jpeg"',
        );
        expect(response.text).toContain(
            'data-product-image="/css/images/cc-icon.png"',
        );
    });

    it("displays all available products", async () => {
        const response = await request(
            appWithProducts([
                validProduct,
                { ...validProduct, id: "p2", name: "Hard Shell Cue Case" },
            ]),
        ).get("/shop");

        expect(response.status).toBe(200);
        expect(response.text).toContain("Pro Series Maple Cue");
        expect(response.text).toContain("Hard Shell Cue Case");
        expect(response.text).toContain("2 results");
    });

    it("displays name, description, category and price", async () => {
        const response = await request(appWithProducts([validProduct])).get(
            "/shop",
        );

        expect(response.text).toContain("Pro Series Maple Cue");
        expect(response.text).toContain("A balanced maple cue.");
        expect(response.text).toContain("Pool Cues");
        expect(response.text).toContain("£89.99");
        expect(response.text).toContain("Loading reviews...");
        expect(response.text).not.toContain('data-product-review-count="12"');
    });

    it("shows stock status and disables adding out-of-stock products", async () => {
        const response = await request(
            appWithProducts([
                { ...validProduct, inStock: true, stock: 4 },
                {
                    ...validProduct,
                    id: "sold-out",
                    name: "Sold Out Cue",
                    inStock: false,
                    stock: 0,
                },
            ]),
        ).get("/shop");

        expect(response.text).toContain(">In stock</p>");
        expect(response.text).toContain(">Out of stock</p>");
        expect(response.text).toMatch(
            /aria-label="Add Sold Out Cue to cart" disabled/,
        );
        expect(response.text).not.toMatch(
            /aria-label="Add Pro Series Maple Cue to cart" disabled/,
        );
    });

    it("shows stock status on featured products", async () => {
        const response = await request(
            appWithProducts([{ ...validProduct, inStock: false, stock: 0 }]),
        ).get("/");

        expect(response.text).toContain(">Out of stock</p>");
        expect(response.text).toMatch(
            /aria-label="Add Pro Series Maple Cue to cart" disabled/,
        );
    });

    it("formats prices as GBP currency", async () => {
        const response = await request(
            appWithProducts([{ ...validProduct, price: 1234.5 }]),
        ).get("/shop");

        expect(response.text).toContain("£1,234.50");
    });

    it.each([
        ["most-reviewed", ["Most Reviewed Cue", "Mid-price Cue", "Cheap Cue", "Unrated Cue"]],
        ["top-rated", ["Cheap Cue", "Most Reviewed Cue", "Mid-price Cue", "Unrated Cue"]],
        ["price-low-high", ["Unrated Cue", "Cheap Cue", "Mid-price Cue", "Most Reviewed Cue"]],
        ["price-high-low", ["Most Reviewed Cue", "Mid-price Cue", "Cheap Cue", "Unrated Cue"]],
    ])("sorts products by %s", async (sort, expectedNames) => {
        const response = await request(appWithProducts(sortingProducts)).get(
            `/shop?sort=${sort}`,
        );

        expect(productNamesInPage(response.text)).toEqual(expectedNames);
    });

    it("renders the selected sort and keeps category and search filters", async () => {
        const response = await request(appWithProducts(sortingProducts)).get(
            "/shop?category=Pool%20Cues&q=Cue&sort=price-low-high",
        );

        expect(response.text).toContain(
            '<input type="hidden" name="category" value="Pool Cues">',
        );
        expect(response.text).toContain(
            '<input type="hidden" name="q" value="Cue">',
        );
        expect(response.text).toContain(
            '<option value="price-low-high" selected>',
        );
        expect(response.text).toContain(
            'href="/shop?category=Pool%20Cues&amp;q=Cue&amp;sort=price-low-high"',
        );
    });

    it("rejects an unsupported sort option", async () => {
        const response = await request(appWithProducts([validProduct])).get(
            "/shop?sort=unknown",
        );

        expect(response.status).toBe(400);
        expect(response.text).toContain("Invalid sort option");
    });

    it.each([
        ["name", { name: null }],
        ["description", { description: null }],
        ["category", { category: null }],
        ["price", { price: null }],
        ["negative price", { price: -5 }],
        ["non-numeric price", { price: "abc" }],
        ["blank name", { name: "   " }],
    ])("hides a product with missing or invalid %s", async (_label, override) => {
        const response = await request(
            appWithProducts([
                validProduct,
                { ...validProduct, id: "bad", name: "Broken Product", ...override },
            ]),
        ).get("/shop");

        expect(response.status).toBe(200);
        expect(response.text).toContain("Pro Series Maple Cue");
        expect(response.text).not.toContain("Broken Product");
        expect(response.text).not.toContain("NaN");
        expect(response.text).toContain("1 result");
    });

    it("ignores entries that are not objects", async () => {
        const response = await request(
            appWithProducts([null, "corrupt", 42, validProduct]),
        ).get("/shop");

        expect(response.status).toBe(200);
        expect(response.text).toContain("1 result");
    });

    it("shows a message when no products are available", async () => {
        const response = await request(appWithProducts([])).get("/shop");

        expect(response.status).toBe(200);
        expect(response.text).toContain("No products available");
    });

    it("shows an error message when the backend fails", async () => {
        const app = createApp({
            getAll: async () => {
                throw new Error("backend down");
            },
        });

        const response = await request(app).get("/shop");

        expect(response.status).toBe(502);
        expect(response.text).toContain("show products right now");
    });
});

describe("GET /api/products/:productId/reviews", () => {
    it("returns only the selected product's reviews and calculates its summary", async () => {
        const listForProduct = vi.fn(async () => [
            { productId: "p1", rating: 5, comment: "Excellent", firstName: "John" },
            { productId: "p1", rating: 3, comment: "Good", firstName: "Sarah" },
            { productId: "p2", rating: 1, comment: "Other product", firstName: "Alex" },
        ]);
        const app = createApp(
            new ProductService({ getAll: async () => [validProduct] }),
            undefined,
            undefined,
            undefined,
            undefined,
            undefined,
            { listMine: async () => [], save: async () => { }, listForProduct },
        );

        const response = await request(app).get("/api/products/p1/reviews");

        expect(response.status).toBe(200);
        expect(listForProduct).toHaveBeenCalledWith("p1", undefined);
        expect(response.body.reviews).toHaveLength(2);
        expect(response.body.reviews.every((review: { productId: string; }) => review.productId === "p1")).toBe(true);
        expect(response.body.averageRating).toBe(4);
        expect(response.body.reviewCount).toBe(2);
    });
});

describe("GET /shop category filter", () => {
    const products = [
        validProduct,
        { ...validProduct, id: "p2", name: "Carbon Break Cue" },
        {
            ...validProduct,
            id: "p3",
            name: "Hard Shell Cue Case",
            category: "Cases",
        },
    ];

    it("displays all available categories as filter options", async () => {
        const response = await request(appWithProducts(products)).get("/shop");

        expect(response.status).toBe(200);
        expect(response.text).toContain('href="/shop?category=Pool%20Cues"');
        expect(response.text).toContain('href="/shop?category=Cases"');
    });

    it("displays only products in the selected category", async () => {
        const response = await request(appWithProducts(products)).get(
            "/shop?category=Pool%20Cues",
        );

        expect(response.status).toBe(200);
        expect(response.text).toContain("Pro Series Maple Cue");
        expect(response.text).toContain("Carbon Break Cue");
        expect(response.text).not.toContain('class="product-name">Hard Shell Cue Case<');
        expect(response.text).toContain("2 results");
    });

    it("displays a single matching product", async () => {
        const response = await request(appWithProducts(products)).get(
            "/shop?category=Cases",
        );

        expect(response.text).toContain("Hard Shell Cue Case");
        expect(response.text).not.toContain('class="product-name">Pro Series Maple Cue<');
        expect(response.text).toContain("1 result");
    });

    it("shows all products when the filter is cleared", async () => {
        const response = await request(appWithProducts(products)).get(
            "/shop?category=",
        );

        expect(response.text).toContain("3 results");
        expect(response.text).toContain('href="/shop" aria-current="page"');
    });

    it("shows a message when no categories are available", async () => {
        const response = await request(appWithProducts([])).get("/shop");

        expect(response.text).toContain("No categories available");
    });

    it("shows a message when no products match the selected category", async () => {
        const response = await request(appWithProducts(products)).get(
            "/shop?category=Snooker%20Balls",
        );

        expect(response.status).toBe(200);
        expect(response.text).toContain("No products found");
        expect(response.text).not.toContain('class="product-name">Pro Series Maple Cue<');
        expect(response.text).not.toContain('class="product-name">Hard Shell Cue Case<');
    });

    it("only displays categories from valid products", async () => {
        const response = await request(
            appWithProducts([
                validProduct,
                { ...validProduct, id: "bad", category: "   " },
                { ...validProduct, id: "bad2", price: null, category: "Ghost" },
            ]),
        ).get("/shop");

        expect(response.text).toContain("?category=Pool%20Cues");
        expect(response.text).not.toContain("?category=Ghost");
        expect(response.text).not.toContain('?category="');
    });

    it("rejects a malformed category parameter", async () => {
        const response = await request(appWithProducts(products)).get(
            "/shop?category=Cases&category=Pool%20Cues",
        );

        expect(response.status).toBe(400);
        expect(response.text).toContain("Invalid category");
        expect(response.text).not.toContain("Hard Shell Cue Case");
    });

    it("escapes the selected category in the page", async () => {
        const response = await request(appWithProducts(products)).get(
            "/shop?category=%3Cscript%3E",
        );

        expect(response.text).not.toContain("<script>");
    });
});
