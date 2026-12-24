export type Book = {
    id: string;
    isbn: string | null;
    name: string;
    authors: string | null;
    publisher: string | null;
    pub_year: number | null;
    subject: string | null;
    material_type: string;
    total_copies: number;
    available_copies: number;
};

export type BookPage = {
    items: Book[];
    total: number;
    page: number;
    size: number;
};