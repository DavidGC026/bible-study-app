import re
import sys

def convert_mysql_to_postgres(input_file, output_file):
    with open(input_file, 'r', encoding='utf-8', errors='replace') as f_in, \
         open(output_file, 'w', encoding='utf-8') as f_out:
        
        in_create_table = False
        
        # Postgres DDL definitions to replace the MySQL ones
        postgres_ddl = """
CREATE TABLE bible_bibles (
    "idBible" SERIAL PRIMARY KEY,
    name VARCHAR(255) NOT NULL,
    abreviation VARCHAR(50) NOT NULL,
    comment VARCHAR(255),
    fuente VARCHAR(50),
    apocrifa SMALLINT,
    fuertes SMALLINT
);

CREATE TABLE bible_books (
    "idBook" SERIAL PRIMARY KEY,
    name VARCHAR(50) NOT NULL,
    testament VARCHAR(1) NOT NULL
);

CREATE TABLE bible_books_references (
    "idBookReference" SERIAL PRIMARY KEY,
    "idBook" INTEGER NOT NULL,
    text VARCHAR(20) NOT NULL
);

CREATE TABLE bible_verses (
    "idVerse" SERIAL PRIMARY KEY,
    "idBible" INTEGER NOT NULL,
    "idBook" INTEGER NOT NULL,
    chapter INTEGER NOT NULL,
    verse INTEGER NOT NULL,
    text TEXT NOT NULL
);

-- Indices
CREATE INDEX idx_verses_book ON bible_verses("idBook");
CREATE INDEX idx_verses_chapter ON bible_verses(chapter);
CREATE INDEX idx_verses_verse ON bible_verses(verse);
"""
        f_out.write(postgres_ddl + "\n")
        
        for line in f_in:
            if line.startswith('/*!') or line.startswith('SET ') or line.startswith('--') or line.strip() == '':
                continue
            
            if line.startswith('CREATE TABLE') or line.startswith('DROP TABLE'):
                in_create_table = True
                continue
            
            if in_create_table:
                if line.strip().endswith(';'):
                    in_create_table = False
                continue
            
            # This handles both the INSERT INTO line and the values lines
            line = re.sub(r'`([^`]+)`', r'"\1"', line)
            
            # Escape strings for Postgres
            line = line.replace("\\'", "''")
            
            line = line.replace("\\r", "\r").replace("\\n", "\n")
            line = line.replace("\\\\par", "\\par")
            
            f_out.write(line)

convert_mysql_to_postgres('bible.sql', 'bible_pg.sql')
print("Conversión completada.")
