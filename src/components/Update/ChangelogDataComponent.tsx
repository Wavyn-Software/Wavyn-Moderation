// src/components/Update/ChangelogDataComponent.tsx

export default function ChangelogDataComponent({ message }: Readonly<{ message: string }>) {
    const lines = message.split("\n");

    const content: React.ReactNode[] = [];

    let listItems: string[] = [];

    const flushList = () => {
        if (listItems.length === 0) {
            return;
        }

        content.push(
            <ul
                key={`list-${content.length}`}
                className="changelog-data-list"
            >
                {listItems.map((item, index) => (
                    <li key={index}>{item}</li>
                ))}
            </ul>
        );

        listItems = [];
    };

    lines.forEach((line, index) => {
        const trimmedLine = line.trim();

        if (!trimmedLine) {
            flushList();

            return;
        }

        // Título Markdown: # Título
        if (trimmedLine.startsWith("#")) {
            flushList();

            const title = trimmedLine.replace(/^#+\s*/, "").trim();

            content.push(
                <h1
                    key={`heading-${index}`}
                    className="changelog-data-title"
                >
                    {title}
                </h1>
            );

            return;
        }

        // Elemento de lista: - Elemento
        if (trimmedLine.startsWith("-")) {
            listItems.push(trimmedLine.replace(/^-\s*/, "").trim());

            return;
        }

        // Texto normal
        flushList();

        content.push(
            <p
                key={`paragraph-${index}`}
                className="changelog-data-text"
            >
                {trimmedLine}
            </p>
        );
    });

    flushList();

    return <div className="changelog-data">{content}</div>;
}
