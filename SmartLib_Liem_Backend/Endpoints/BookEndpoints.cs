using SmartLib.Api.Data;

namespace SmartLib.Api.Endpoints;

public static class BookEndpoints
{
    public static IEndpointRouteBuilder MapBookEndpoints(this IEndpointRouteBuilder app)
    {
        var group = app.MapGroup("/api/books")
            .WithTags("Books");

        // GET /api/books?q=clean&category=Tin%20học&availableOnly=true
        group.MapGet("/", (string? q, string? category, bool? availableOnly) =>
        {
            IEnumerable<Models.Book> query = SmartLibStore.Books;

            if (!string.IsNullOrWhiteSpace(q))
            {
                var keyword = q.Trim();
                query = query.Where(book =>
                    ContainsIgnoreCase(book.Title, keyword) ||
                    ContainsIgnoreCase(book.Author, keyword) ||
                    ContainsIgnoreCase(book.Category, keyword) ||
                    ContainsIgnoreCase(book.Isbn, keyword) ||
                    ContainsIgnoreCase(book.Publisher, keyword));
            }

            if (!string.IsNullOrWhiteSpace(category) &&
                !category.Equals("tất cả", StringComparison.OrdinalIgnoreCase))
            {
                query = query.Where(book =>
                    string.Equals(book.Category, category.Trim(), StringComparison.OrdinalIgnoreCase));
            }

            if (availableOnly == true)
                query = query.Where(book => book.Available > 0);

            var items = query
                .OrderBy(book => book.Title)
                .ToList();

            return Results.Ok(new
            {
                total = items.Count,
                items
            });
        })
        .WithName("GetBooks")
        .WithSummary("Tra cứu, tìm kiếm và lọc danh sách sách")
        .Produces<object>(StatusCodes.Status200OK);

        // GET /api/books/B1
        group.MapGet("/{id}", (string id) =>
        {
            var book = SmartLibStore.Books.FirstOrDefault(book =>
                book.Id.Equals(id, StringComparison.OrdinalIgnoreCase));

            return book is null
                ? Results.NotFound(new { message = $"Không tìm thấy sách có mã '{id}'." })
                : Results.Ok(book);
        })
        .WithName("GetBookById")
        .WithSummary("Xem thông tin chi tiết một cuốn sách")
        .Produces<Models.Book>(StatusCodes.Status200OK)
        .Produces(StatusCodes.Status404NotFound);

        // GET /api/books/categories
        group.MapGet("/categories", () =>
        {
            var categories = SmartLibStore.Books
                .Select(book => book.Category)
                .Where(category => !string.IsNullOrWhiteSpace(category))
                .Distinct(StringComparer.OrdinalIgnoreCase)
                .OrderBy(category => category)
                .ToList();

            return Results.Ok(categories);
        })
        .WithName("GetBookCategories")
        .WithSummary("Lấy danh sách thể loại sách");

        return app;
    }

    private static bool ContainsIgnoreCase(string? source, string keyword) =>
        !string.IsNullOrEmpty(source) &&
        source.Contains(keyword, StringComparison.OrdinalIgnoreCase);
}
