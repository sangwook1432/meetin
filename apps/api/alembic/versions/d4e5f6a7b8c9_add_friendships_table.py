"""add_friendships_table

Revision ID: d4e5f6a7b8c9
Revises: a7c097f14993
Create Date: 2026-03-08

"""
from alembic import op
import sqlalchemy as sa

# revision identifiers
revision = 'd4e5f6a7b8c9'
down_revision = 'a7c097f14993'
branch_labels = None
depends_on = None


def upgrade() -> None:
    # Friendship status enum
    friendship_status = sa.Enum(
        'PENDING', 'ACCEPTED', 'REJECTED', 'BLOCKED',
        name='friendship_status_enum'
    )
    friendship_status.create(op.get_bind(), checkfirst=True)

    op.create_table(
        'friendships',
        sa.Column('id', sa.Integer(), primary_key=True),
        sa.Column('requester_id', sa.Integer(), sa.ForeignKey('users.id', ondelete='CASCADE'), nullable=False),
        sa.Column('addressee_id', sa.Integer(), sa.ForeignKey('users.id', ondelete='CASCADE'), nullable=False),
        sa.Column('status', sa.Enum('PENDING', 'ACCEPTED', 'REJECTED', 'BLOCKED', name='friendship_status_enum'), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('updated_at', sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint('requester_id', 'addressee_id', name='uq_friendship_pair'),
    )
    op.create_index('ix_friendship_requester_id', 'friendships', ['requester_id'])
    op.create_index('ix_friendship_addressee_id', 'friendships', ['addressee_id'])


def downgrade() -> None:
    op.drop_index('ix_friendship_addressee_id', table_name='friendships')
    op.drop_index('ix_friendship_requester_id', table_name='friendships')
    op.drop_table('friendships')
