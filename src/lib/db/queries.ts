import { db } from ".";
import { categories, products } from "./schema";
import { and, desc, eq, inArray, isNull, notInArray, or, sql } from "drizzle-orm";
import { HIDDEN_CATEGORY_SLUGS, HIDDEN_PRODUCT_NAME_PATTERN } from "@/constants/catalog";

export type LocalizedString = Record<string, string>;
export type Category = typeof categories.$inferSelect;
export type Product = typeof products.$inferSelect;

/**
 * Products customers may see and buy: active, and not part of a hidden line.
 * Every storefront query (and checkout) must use this; the admin must not.
 */
export function isVisibleProduct() {
    const hiddenCategoryIds = db
        .select({ id: categories.id })
        .from(categories)
        .where(inArray(categories.slug, HIDDEN_CATEGORY_SLUGS));

    return and(
        eq(products.active, true),
        or(isNull(products.categoryId), notInArray(products.categoryId, hiddenCategoryIds)),
        sql`CAST(${products.name} AS TEXT) !~* ${HIDDEN_PRODUCT_NAME_PATTERN}`,
    );
}

export async function getCategoryBySlug(slug: string): Promise<Category | undefined> {
    if (HIDDEN_CATEGORY_SLUGS.includes(slug)) return undefined;

    return await db.query.categories.findFirst({
        where: eq(categories.slug, slug),
    }) as Category | undefined;
}

export async function getProductsByCategory(categorySlug: string): Promise<Product[]> {
    const category = await getCategoryBySlug(categorySlug);
    if (!category) return [];

    return await db.query.products.findMany({
        where: and(eq(products.categoryId, category.id), isVisibleProduct()),
        orderBy: (products, { desc }) => [desc(products.created_at)],
    }) as Product[];
}

export async function getProductBySlug(slug: string): Promise<Product | undefined> {
    return await db.query.products.findFirst({
        where: and(eq(products.slug, slug), isVisibleProduct()),
    }) as Product | undefined;
}

export async function getAllCategories(): Promise<Category[]> {
    return await db.query.categories.findMany({
        where: and(eq(categories.active, true), notInArray(categories.slug, HIDDEN_CATEGORY_SLUGS)),
    }) as Category[];
}

export async function getFeaturedProducts(limit = 4) {
    const featuredProducts = await db
      .select({
        product: products,
        category: categories,
      })
      .from(products)
      .leftJoin(categories, eq(products.categoryId, categories.id))
      .where(isVisibleProduct())
      .orderBy(desc(products.created_at))
      .limit(limit);

    return featuredProducts.map(({ product, category }) => ({
      ...product,
      category,
    }));
}
