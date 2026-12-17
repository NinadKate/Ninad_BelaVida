import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { products } from "@/lib/db/schema";
import { eq, sql } from "drizzle-orm";
import { getServerSession } from "next-auth";
import { authOptions } from "../auth/[...nextauth]/route";
import { users } from "@/lib/db/schema";

function syncRegionalPrices(
  prices: unknown,
  previousPrice: string,
  nextPrice: string,
) {
  if (!prices || typeof prices !== "object" || Array.isArray(prices)) {
    return prices;
  }

  return Object.fromEntries(
    Object.entries(prices as Record<string, unknown>).map(([key, value]) => {
      const normalizedValue =
        value === null || value === undefined ? "" : String(value);

      if (normalizedValue === "" || normalizedValue === previousPrice) {
        return [key, nextPrice];
      }

      return [key, normalizedValue];
    }),
  );
}

// Postgres foreign_key_violation. Drizzle wraps the driver error in `cause`.
function isForeignKeyViolation(error: any) {
  return (error?.code ?? error?.cause?.code) === "23503";
}

async function checkAdmin() {
  const session = await getServerSession(authOptions);
  if (!session?.user?.email) return false;
  const user = await db.query.users.findFirst({
    where: eq(users.email, session.user.email),
  });
  return user?.role === "admin";
}

export async function POST(req: Request) {
  if (!(await checkAdmin())) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = await req.json();
    const {
      slug,
      sku,
      price,
      prices,
      name,
      description,
      categoryId,
      images,
      stock,
    } = body;

    // Basic validation
    if (!slug || !price || !name || !description) {
      return NextResponse.json(
        { error: "Missing required fields" },
        { status: 400 },
      );
    }

    // Check for duplicate SKU
    if (sku !== undefined && sku !== null && sku !== "") {
      const existingProduct = await db.query.products.findFirst({
        where: eq(products.sku, sku),
      });
      if (existingProduct) {
        return NextResponse.json(
          { error: `A product with SKU '${sku}' already exists.` },
          { status: 409 },
        );
      }
    }

    await db.insert(products).values({
      slug,
      sku,
      price: price.toString(),
      prices: prices || {},
      name,
      description,
      categoryId: Number(categoryId),
      images,
      stock: Number(stock),
      active: true,
    });

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Create product error:", error);
    return NextResponse.json(
      { error: "Internal Server Error" },
      { status: 500 },
    );
  }
}

export async function PUT(req: Request) {
  if (!(await checkAdmin())) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = await req.json();
    const {
      id,
      slug,
      sku,
      price,
      prices,
      name,
      description,
      categoryId,
      images,
      stock,
      active,
    } = body;

    if (!id) {
      return NextResponse.json({ error: "Missing ID" }, { status: 400 });
    }

    const existingProduct = await db.query.products.findFirst({
      where: eq(products.id, id),
    });

    if (!existingProduct) {
      return NextResponse.json({ error: "Product not found" }, { status: 404 });
    }

    // Check for duplicate SKU

    if (sku) {
      const existingProduct = await db.query.products.findFirst({
        where: eq(products.sku, sku),
      });
      if (existingProduct && existingProduct.id !== id) {
        return NextResponse.json(
          { error: `A product with SKU '${sku}' already exists.` },
          { status: 409 },
        );
      }
    }

    // Only pass explicitly known fields to prevent Drizzle errors from unknown client-side keys
    const updates: Record<string, any> = {};
    if (slug !== undefined) updates.slug = slug;
    if (sku !== undefined) updates.sku = sku;
    if (price !== undefined) {
      const nextPrice = price.toString();
      updates.price = nextPrice;
      updates.prices = syncRegionalPrices(
        prices !== undefined ? prices : existingProduct.prices,
        existingProduct.price.toString(),
        nextPrice,
      );
    } else if (prices !== undefined) {
      updates.prices = prices;
    }
    if (name !== undefined) updates.name = name;
    if (description !== undefined) updates.description = description;
    if (categoryId !== undefined) updates.categoryId = Number(categoryId);
    if (images !== undefined) updates.images = images;
    if (stock !== undefined) updates.stock = Number(stock);
    if (active !== undefined) updates.active = active;

    await db.update(products).set(updates).where(eq(products.id, id));

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Update product error:", error);
    return NextResponse.json(
      { error: "Internal Server Error" },
      { status: 500 },
    );
  }
}

export async function DELETE(req: Request) {
    if (!await checkAdmin()) {
        return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    try {
        const { searchParams } = new URL(req.url);
        const id = searchParams.get("id");

        if (!id) {
            return NextResponse.json({ error: "Missing ID" }, { status: 400 });
        }

        const productId = Number(id);

        try {
            await db.delete(products).where(eq(products.id, productId));
        } catch (error) {
            if (!isForeignKeyViolation(error)) throw error;

            // The product appears in past orders, so the row has to stay.
            // Deactivate it instead, and free its slug so it can be reused.
            await db
                .update(products)
                .set({
                    active: false,
                    slug: sql`${products.slug} || ${`-deleted-${productId}`}`,
                })
                .where(eq(products.id, productId));
        }

        return NextResponse.json({ success: true });
    } catch (error) {
        console.error("Delete product error:", error);
        return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
    }
}
