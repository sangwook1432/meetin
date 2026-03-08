"""add_meeting_schedules_table

Revision ID: e5f6a7b8c9d0
Revises: d4e5f6a7b8c9
Create Date: 2026-03-08

"""
from alembic import op
import sqlalchemy as sa

revision = 'e5f6a7b8c9d0'
down_revision = 'd4e5f6a7b8c9'
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        'meeting_schedules',
        sa.Column('id', sa.Integer(), primary_key=True),
        sa.Column('meeting_id', sa.Integer(), sa.ForeignKey('meetings.id', ondelete='CASCADE'), nullable=False),
        sa.Column('chat_room_id', sa.Integer(), sa.ForeignKey('chat_rooms.id', ondelete='CASCADE'), nullable=False),
        sa.Column('proposed_by', sa.Integer(), sa.ForeignKey('users.id', ondelete='SET NULL'), nullable=True),
        sa.Column('scheduled_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('location', sa.String(200), nullable=True),
        sa.Column('note', sa.Text(), nullable=True),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('updated_at', sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint('meeting_id', name='uq_meeting_schedule_meeting_id'),
    )
    op.create_index('ix_meeting_schedules_meeting_id', 'meeting_schedules', ['meeting_id'])
    op.create_index('ix_meeting_schedules_chat_room_id', 'meeting_schedules', ['chat_room_id'])


def downgrade() -> None:
    op.drop_index('ix_meeting_schedules_chat_room_id', table_name='meeting_schedules')
    op.drop_index('ix_meeting_schedules_meeting_id', table_name='meeting_schedules')
    op.drop_table('meeting_schedules')
