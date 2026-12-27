// Local source fixture for the port lab. This address identifies the example only.
use anchor_lang::prelude::*;

declare_id!("Survey1111111111111111111111111111111111111");

#[program]
pub mod survey_desk {
    use super::*;

    pub fn open_survey(ctx: Context<OpenSurvey>, job: u64) -> Result<()> {
        let survey = &mut ctx.accounts.survey;
        survey.surveyor = ctx.accounts.surveyor.key();
        survey.job = job;
        survey.ready = false;
        Ok(())
    }

    pub fn mark_ready(ctx: Context<MarkReady>) -> Result<()> {
        ctx.accounts.survey.ready = true;
        Ok(())
    }
}

#[derive(Accounts)]
pub struct OpenSurvey<'info> {
    #[account(mut)]
    pub surveyor: Signer<'info>,
    #[account(init, payer = surveyor, space = 8 + 32 + 8 + 1)]
    pub survey: Account<'info, Survey>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct MarkReady<'info> {
    pub surveyor: Signer<'info>,
    #[account(mut, has_one = surveyor)]
    pub survey: Account<'info, Survey>,
}

#[account]
pub struct Survey {
    pub surveyor: Pubkey,
    pub job: u64,
    pub ready: bool,
}
