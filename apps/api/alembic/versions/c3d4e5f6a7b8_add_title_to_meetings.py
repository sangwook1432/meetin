"""add title and schedule to meetings

Revision ID: c3d4e5f6a7b8
Revises: b2c3d4e5f6a7
Create Date: 2026-03-08 00:00:00.000000

변경 내용:
  - meetings.title VARCHAR(100) 추가 (미팅 목록 제목)
"""
from __future__ import annotations

import sqlalchemy as sa
from alembic import op


revision = 'c3d4e5f6a7b8'
down_revision = 'b2c3d4e5f6a7'
branch_labels = None
depends_on = None


def upgrade():
    op.add_column('meetings', sa.Column('title', sa.String(100), nullable=True))


def downgrade():
    op.drop_column('meetings', 'title')
