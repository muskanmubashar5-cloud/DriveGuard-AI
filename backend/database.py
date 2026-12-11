import sqlite3

from pathlib import Path
from datetime import datetime


# Database location

BASE_DIR = Path(__file__).resolve().parent.parent

DB_PATH = BASE_DIR / "driveguard.db"


# Connect to database

def get_connection():

    conn = sqlite3.connect(DB_PATH)

    conn.row_factory = sqlite3.Row

    return conn


# Create alerts table

def init_database():

    conn = get_connection()

    conn.execute("""
        CREATE TABLE IF NOT EXISTS alerts (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            timestamp TEXT NOT NULL,
            detection TEXT NOT NULL,
            status TEXT NOT NULL
        )
    """)

    conn.commit()
    conn.close()

    print("DriveGuard database initialized successfully")


# Save detection warning

def save_alert(detection, status):

    conn = get_connection()

    timestamp = datetime.now().isoformat(
        timespec="seconds"
    )

    conn.execute("""
        INSERT INTO alerts (
            timestamp,
            detection,
            status
        )
        VALUES (?, ?, ?)
    """, (timestamp, detection, status))

    conn.commit()
    conn.close()


# Retrieve alert history

def get_alerts():

    conn = get_connection()

    rows = conn.execute("""
        SELECT * FROM alerts
        ORDER BY id DESC
        LIMIT 100
    """).fetchall()

    conn.close()

    return [dict(row) for row in rows]


# Retrieve detection statistics

def get_statistics():

    conn = get_connection()

    rows = conn.execute("""
        SELECT detection, COUNT(*) AS total
        FROM alerts
        GROUP BY detection
    """).fetchall()

    conn.close()

    return [dict(row) for row in rows]


# Test database

if __name__ == "__main__":

    init_database()